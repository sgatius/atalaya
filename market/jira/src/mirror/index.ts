import path from "node:path";
import type { Config } from "../config.js";
import { Mirror, type MirrorJira } from "./sync.js";

/** Carpeta fija del espejo, relativa a la raíz de Atalaya (ignorada por git) */
export const MIRROR_DIR = path.join(".atalaya", "jira");

export function atalayaRoot(): string {
  const i = process.argv.indexOf("--atalaya-root");
  return path.resolve((i >= 0 ? process.argv[i + 1] : undefined) || process.env.ATALAYA_ROOT || process.cwd());
}

/** Carpeta por defecto de los adjuntos descargados: <atalayaRoot>/.atalaya/jira/_adjuntos/<ISSUE>/ */
export function attachmentsDir(issueKey: string, root = atalayaRoot()): string {
  return path.resolve(root, MIRROR_DIR, "_adjuntos", issueKey);
}

export function createMirror(jira: MirrorJira, config: Config, root = atalayaRoot()): Mirror {
  return new Mirror(jira, {
    root: path.resolve(root, MIRROR_DIR),
    storyPointsField: config.storyPointsField,
    acceptanceField: config.acceptanceField,
    atalayaRoot: root,
  });
}

export { Mirror, MirrorError, formatPlan } from "./sync.js";
export type { MirrorJira, Plan, PullProgress, PullResult, TreeNode } from "./sync.js";
