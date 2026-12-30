const obsidian = require("obsidian");

const NON_BOOK_DIRS = new Set(["assets"]);
const LOGS_DIR = "logs";
const TOC_FILE = "目次.md";
// 「3-5_〇〇」のような「章-節_タイトル」の形のファイル名
const NUMBERED_RE = /^(\d+)-(\d+)_/;
// ファイル名やリンクに使えない文字
const INVALID_CHARS_RE = /[\\/:*?"<>|#^[\]]/;
// 新しいノートの最初に入れる front matter
const FRONT_MATTER = ["---", "resume_cmd:", "  -", "---", ""].join("\n");

// 開いているファイルのパスから「<本の名前>」のフォルダを取り出す。本のフォルダの外なら null を返す
function findBookDir(filePath) {
  const parts = filePath.split("/");
  const topDir = parts[0];
  if (parts.length < 2 || topDir.startsWith(".") || NON_BOOK_DIRS.has(topDir)) return null;
  return topDir;
}

// 一番大きい番号のファイルを探して、その次の番号を「3-6_」の形で返す
function nextPrefix(basenames) {
  let last = null;
  for (const basename of basenames) {
    const match = basename.match(NUMBERED_RE);
    if (!match) continue;
    const chapter = Number(match[1]);
    const section = Number(match[2]);
    if (
      last === null ||
      chapter > last.chapter ||
      (chapter === last.chapter && section > last.section)
    ) {
      last = { chapter, section };
    }
  }
  if (last === null) return "1-1_";
  return `${last.chapter}-${last.section + 1}_`;
}

// 目次の末尾にノートへのリンクを1行足す。同じリンクがすでにあれば何も足さない
function appendTocLink(tocContent, noteName) {
  const link = `[[${noteName}]]`;
  if (tocContent.includes(link)) return tocContent;
  const separator = tocContent === "" || tocContent.endsWith("\n") ? "" : "\n";
  return `${tocContent}${separator}${link}\n`;
}

class NoteNameModal extends obsidian.Modal {
  constructor(app, initialName, onSubmit) {
    super(app);
    this.initialName = initialName;
    this.onSubmit = onSubmit;
  }

  onOpen() {
    this.titleEl.setText("新しいログノート");

    const input = this.contentEl.createEl("input", { type: "text" });
    input.value = this.initialName;
    input.style.width = "100%";

    input.addEventListener("keydown", (event) => {
      // 日本語の変換を確定する Enter では作成しない
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      this.close();
      this.onSubmit(input.value.trim());
    });

    // 番号のすぐ後ろからタイトルを打てるように、カーソルを末尾に置く
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  onClose() {
    this.contentEl.empty();
  }
}

class BookLogNotePlugin extends obsidian.Plugin {
  async onload() {
    this.addCommand({
      id: "create-next-log-note",
      name: "Create next log note",
      callback: () => this.promptNoteName(),
    });
  }

  promptNoteName() {
    const activeFile = this.app.workspace.getActiveFile();
    const bookDir = activeFile ? findBookDir(activeFile.path) : null;
    if (bookDir === null) {
      new obsidian.Notice("<本の名前>/ の中のファイルを開いてから実行してください");
      return;
    }

    const logsDir = `${bookDir}/${LOGS_DIR}`;
    const logsFolder = this.app.vault.getAbstractFileByPath(logsDir);
    const basenames =
      logsFolder instanceof obsidian.TFolder
        ? logsFolder.children
            .filter((child) => child instanceof obsidian.TFile && child.extension === "md")
            .map((file) => file.basename)
        : [];

    new NoteNameModal(this.app, nextPrefix(basenames), (name) =>
      this.createNote(bookDir, logsDir, name, activeFile)
    ).open();
  }

  async createNote(bookDir, logsDir, name, activeFile) {
    if (name === "") return;
    if (INVALID_CHARS_RE.test(name)) {
      new obsidian.Notice(`ファイル名に使えない文字が入っています: ${name}`);
      return;
    }

    const notePath = `${logsDir}/${name}.md`;
    if (this.app.vault.getAbstractFileByPath(notePath)) {
      new obsidian.Notice(`同じ名前のノートがすでにあります: ${name}`);
      return;
    }

    try {
      if (!this.app.vault.getAbstractFileByPath(logsDir)) {
        await this.app.vault.createFolder(logsDir);
      }
      const note = await this.app.vault.create(notePath, FRONT_MATTER);
      await this.leafForNewNote(activeFile).openFile(note);
    } catch (error) {
      new obsidian.Notice(`ノートを作れませんでした: ${error.message}`);
      return;
    }

    await this.addLinkToToc(bookDir, name);
  }

  // 目次.md がない本では何もしない
  async addLinkToToc(bookDir, noteName) {
    const tocFile = this.app.vault.getAbstractFileByPath(`${bookDir}/${TOC_FILE}`);
    if (!(tocFile instanceof obsidian.TFile)) return;

    try {
      await this.app.vault.process(tocFile, (content) => appendTocLink(content, noteName));
    } catch (error) {
      new obsidian.Notice(`${TOC_FILE} にリンクを追加できませんでした: ${error.message}`);
    }
  }

  // PDF を開いているタブでコマンドを実行したときは、PDF を閉じないように別のタブでノートを開く
  leafForNewNote(activeFile) {
    if (activeFile.extension === "md") return this.app.workspace.getLeaf(false);
    const markdownLeaf = this.app.workspace.getLeavesOfType("markdown")[0];
    return markdownLeaf ?? this.app.workspace.getLeaf("tab");
  }
}

module.exports = BookLogNotePlugin;
module.exports.findBookDir = findBookDir;
module.exports.nextPrefix = nextPrefix;
module.exports.appendTocLink = appendTocLink;
