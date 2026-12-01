import { copyFile, mkdir } from "node:fs/promises";
import { projectRoot, siteFiles } from "./site-files.js";

for (const path of siteFiles.keys()) {
  const destination = new URL("dist" + path, projectRoot);
  await mkdir(new URL("./", destination), { recursive: true });
  await copyFile(new URL("." + path, projectRoot), destination);
}

console.log("Built Locale Check in dist/.");
