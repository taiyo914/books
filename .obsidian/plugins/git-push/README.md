## 概要

コマンドパレットから、vault の git add → commit → push をまとめて実行するプラグイン。`.obsidian` の中のファイルは対象にしない。

## 使い方

cmd P でコマンドパレットを開き、次のどちらかを選択する。

- 「Git Push: add → commit → push」
- 「Git Push: add → commit → push（メッセージを入力）」
    - 空のまま Enter を押すと、上のコマンドと同じメッセージになる。

## コミットメッセージ

```
2026-10-07: 作成1, 更新2, 削除0

作成:
- notes/A.md

更新:
- notes/B.md
- notes/MOC.md
```
