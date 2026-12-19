import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const port = Number(process.env.PORT || 4173);
createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://localhost");
    let file =
      u.pathname === "/demo.js" ? "public/demo.js" : "public/demo.html";
    res.setHeader(
      "Content-Type",
      file.endsWith(".js")
        ? "text/javascript; charset=utf-8"
        : "text/html; charset=utf-8",
    );
    res.end(await readFile(file));
  } catch {
    res.writeHead(404);
    res.end();
  }
}).listen(port, "127.0.0.1", () =>
  console.log(`Demo: http://127.0.0.1:${port}/news`),
);
