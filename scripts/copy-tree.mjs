import { copyFileSync, lstatSync, mkdirSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";

export function copyTree(source, destination) {
  const info = lstatSync(source);
  if (info.isDirectory()) {
    mkdirSync(destination, { recursive: true });
    for (const entry of readdirSync(source)) {
      copyTree(join(source, entry), join(destination, entry));
    }
    return;
  }
  if (!info.isFile()) throw new Error(`只支持复制普通文件和目录：${source}`);
  mkdirSync(dirname(destination), { recursive: true });
  copyFileSync(source, destination);
}
