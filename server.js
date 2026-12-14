const http = require("node:http");

const PORT = process.env.PORT || 3000;
const HOST = "127.0.0.1";

let items = [
  { id: 1, name: "Sample Item", completed: false }
];
let nextId = 2;

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

function parseJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";

    req.on("data", (chunk) => {
      raw += chunk.toString("utf8");
      if (raw.length > 1_000_000) {
        reject(new Error("Payload too large"));
        req.destroy();
      }
    });

    req.on("end", () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

function getItemId(pathname) {
  const match = pathname.match(/^\/items\/(\d+)$/);
  if (!match) return null;
  return Number.parseInt(match[1], 10);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const { pathname } = url;

  if (req.method === "GET" && pathname === "/") {
    sendJson(res, 200, { message: "Hello from Node.js HTTP server" });
    return;
  }

  if (req.method === "GET" && pathname === "/health") {
    sendJson(res, 200, { status: "ok", uptime: process.uptime() });
    return;
  }

  // GET /items
  if (req.method === "GET" && pathname === "/items") {
    sendJson(res, 200, { count: items.length, data: items });
    return;
  }

  // POST /items
  if (req.method === "POST" && pathname === "/items") {
    try {
      const body = await parseJsonBody(req);
      if (!body.name || typeof body.name !== "string" || !body.name.trim()) {
        sendJson(res, 400, { error: "Field 'name' is required and must be a non-empty string" });
        return;
      }

      const newItem = {
        id: nextId++,
        name: body.name.trim(),
        completed: Boolean(body.completed),
      };
      items.push(newItem);
      sendJson(res, 201, { data: newItem });
    } catch (err) {
      const code = err.message === "Payload too large" ? 413 : 400;
      sendJson(res, code, { error: err.message });
    }
    return;
  }

  // Routes with /items/:id
  const itemId = getItemId(pathname);
  if (itemId !== null) {
    const index = items.findIndex((item) => item.id === itemId);

    // GET /items/:id
    if (req.method === "GET") {
      if (index === -1) {
        sendJson(res, 404, { error: `Item ${itemId} not found` });
        return;
      }
      sendJson(res, 200, { data: items[index] });
      return;
    }

    // PUT /items/:id
    if (req.method === "PUT") {
      if (index === -1) {
        sendJson(res, 404, { error: `Item ${itemId} not found` });
        return;
      }

      try {
        const body = await parseJsonBody(req);
        if (body.name !== undefined) {
          if (typeof body.name !== "string" || !body.name.trim()) {
            sendJson(res, 400, { error: "Field 'name' must be a non-empty string" });
            return;
          }
          items[index].name = body.name.trim();
        }
        if (body.completed !== undefined) {
          items[index].completed = Boolean(body.completed);
        }

        sendJson(res, 200, { data: items[index] });
      } catch (err) {
        const code = err.message === "Payload too large" ? 413 : 400;
        sendJson(res, code, { error: err.message });
      }
      return;
    }

    // DELETE /items/:id
    if (req.method === "DELETE") {
      if (index === -1) {
        sendJson(res, 404, { error: `Item ${itemId} not found` });
        return;
      }
      const [deleted] = items.splice(index, 1);
      sendJson(res, 200, { deleted });
      return;
    }
  }

  sendJson(res, 404, { error: "Not Found" });
});

server.listen(PORT, HOST, () => {
  console.log(`Server running at http://${HOST}:${PORT}`);
});
