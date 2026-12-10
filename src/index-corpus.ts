// demo-data 폴더를 AutoRAG로 색인한다. 처음 한 번, 또는 색인을 새로 만들 때.
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { config } from "./config";

async function autorag(args: string[]): Promise<void> {
  const proc = Bun.spawn(["autorag", ...args], { stdout: "inherit", stderr: "inherit" });
  const code = await proc.exited;
  if (code !== 0) throw new Error(`autorag ${args.join(" ")} 실패 (exit ${code})`);
}

mkdirSync(dirname(config.autoragConfig), { recursive: true });
if (!existsSync(config.autoragConfig)) {
  await autorag([
    "lite",
    "init",
    "--search-paths",
    config.corpusDir,
    "--workspace",
    config.autoragWorkspace,
    "--memory-path",
    `${dirname(config.autoragConfig)}/memory.json`,
    "--config",
    config.autoragConfig,
  ]);
}
await autorag(["lite", "refresh", "--config", config.autoragConfig]);
