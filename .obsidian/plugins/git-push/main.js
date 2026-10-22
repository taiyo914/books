const obsidian = require("obsidian");
const { execFile } = require("child_process");
const { promisify } = require("util");

const execFileAsync = promisify(execFile);

// Obsidian をアプリとして起動すると Homebrew の PATH が読み込まれないため、ここで足しておく
const GIT_ENV = {
  ...process.env,
  PATH: `/opt/homebrew/bin:/usr/local/bin:${process.env.PATH ?? ""}`,
};

// add / commit の対象。.obsidian の変更は手動でコミットするので外す
const TARGET_PATHS = [".", ":(exclude).obsidian"];

async function git(cwd, args) {
  const { stdout } = await execFileAsync("git", args, { cwd, env: GIT_ENV });
  return stdout.trim();
}

// メッセージに出す順番と、それぞれの言い方
const STATUS_VERBS = [
  ["A", "作成"],
  ["M", "更新"],
  ["D", "削除"],
];

// ステージされたファイルの一覧を { status, path } の配列で返す
async function stagedEntries(cwd) {
  // -z を付けると日本語のファイル名がエスケープされず、区切りが NUL 文字になる。
  // --no-renames を付けて、名前の変更は「削除」と「追加」の2件として受け取る
  const out = await git(cwd, ["diff", "--cached", "--name-status", "--no-renames", "-z", "--", ...TARGET_PATHS]);
  const tokens = out.split("\0").filter(Boolean);
  const entries = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    entries.push({ status: tokens[i][0], path: tokens[i + 1] });
  }
  return entries;
}

function today() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// コミットメッセージを作る。1行目は日付と件数、空行をはさんで、作成・更新・削除したファイルを並べる
//
//   2026-10-07: 作成1, 更新5, 削除2
//
//   作成:
//   - notes/A.md
//   ...
function buildMessage(entries) {
  const counts = [];
  const sections = [];
  for (const [status, verb] of STATUS_VERBS) {
    const paths = entries.filter((e) => e.status === status).map((e) => e.path);
    counts.push(`${verb}${paths.length}`);
    if (paths.length > 0) sections.push(`${verb}:\n${paths.map((p) => `- ${p}`).join("\n")}`);
  }
  return `${today()}: ${counts.join(", ")}\n\n${sections.join("\n\n")}`;
}

// コミットメッセージを入力するモーダル。空のまま Enter を押すと日付・件数・ファイルの一覧をメッセージに使う
class CommitMessageModal extends obsidian.Modal {
  constructor(app, onSubmit) {
    super(app);
    this.onSubmit = onSubmit;
  }

  onOpen() {
    this.titleEl.setText("コミットメッセージ");
    const input = this.contentEl.createEl("input", {
      type: "text",
      placeholder: "空なら「日付: 作成◯, 更新◯, 削除◯」とファイルの一覧を使う",
    });
    input.style.width = "100%";
    input.addEventListener("keydown", (e) => {
      // 日本語入力の変換確定の Enter では送信しない
      if (e.key !== "Enter" || e.isComposing) return;
      e.preventDefault();
      const message = input.value.trim();
      this.close();
      this.onSubmit(message);
    });
    input.focus();
  }

  onClose() {
    this.contentEl.empty();
  }
}

module.exports = class GitPushPlugin extends obsidian.Plugin {
  running = false;

  async onload() {
    this.basePath = this.app.vault.adapter.getBasePath();

    this.addCommand({
      id: "add-commit-push",
      name: "add → commit → push（メッセージを入力）",
      callback: () => new CommitMessageModal(this.app, (msg) => this.run(msg)).open(),
    });

    this.addCommand({
      id: "add-commit-push-quick",
      name: "add → commit → push（日付と件数のメッセージで即実行）",
      callback: () => this.run(""),
    });
  }

  async run(message) {
    // 二重に実行すると git の index.lock がぶつかるので、実行中は受け付けない
    if (this.running) {
      new obsidian.Notice("Git Push: 実行中です");
      return;
    }
    this.running = true;
    const progress = new obsidian.Notice("Git Push: 実行中…", 0);

    try {
      await git(this.basePath, ["add", "-A", "--", ...TARGET_PATHS]);

      // ステージされた変更があるときだけコミットする。変更がなくても未 push のコミットは push する
      const entries = await stagedEntries(this.basePath);
      // メッセージが空なら、日付・件数・ファイルの一覧をメッセージにする
      const commitMessage = message || buildMessage(entries);
      if (entries.length > 0) {
        // パスを指定してコミットし、手動でステージした .obsidian の変更が混ざらないようにする
        await git(this.basePath, ["commit", "-m", commitMessage, "--", ...TARGET_PATHS]);
      }

      await git(this.basePath, ["push"]);

      new obsidian.Notice(
        entries.length > 0
          ? `Git Push: コミットして push しました\n${commitMessage.split("\n")[0]}`
          : "Git Push: 変更はありませんでした（push のみ実行）",
        entries.length > 0 ? 8000 : undefined
      );
    } catch (e) {
      console.error("[git-push]", e);
      const detail = (e.stderr || e.message || String(e)).trim();
      new obsidian.Notice(`Git Push: 失敗しました\n${detail}`, 10000);
    } finally {
      progress.hide();
      this.running = false;
    }
  }
};

// メッセージの作り方だけを Obsidian の外から確かめられるようにする
module.exports.buildMessage = buildMessage;
