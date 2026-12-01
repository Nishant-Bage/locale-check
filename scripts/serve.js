import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { projectRoot, siteFiles } from "./site-files.js";

const port = Number(process.env.PORT ?? 4173);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error("PORT must be an integer between 0 and 65535.");
  process.exit(1);
}

const server = createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  const path = request.url.split("?", 1)[0];
  const asset = path === "/" ? "/index.html" : path;
  const type = siteFiles.get(asset);
  if (!type) {
    response.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(new URL("." + asset, projectRoot));
    response.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    response.end(request.method === "HEAD" ? undefined : content);
  } catch {
    response.writeHead(500).end("Unable to read the requested app file.");
  }
});

server.on("error", (error) => {
  console.error(error.code === "EADDRINUSE" ? "Port already in use. Choose another PORT." : error.message);
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () => {
  console.log("Locale Check is ready at http://127.0.0.1:" + server.address().port);
});
