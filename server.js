
const http = require("node:http");
const { pool, initDb } = require("./db");

const PORT = process.env.PORT || 3000;
const HOST = "127.0.0.1";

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

  try {
    if (req.method === "GET" && pathname === "/") {
      sendJson(res, 200, { message: "Hello from Node.js HTTP server" });
      return;
    }

    if (req.method === "GET" && pathname === "/health") {
      await pool.query("SELECT 1;");
      sendJson(res, 200, { status: "ok", db: "connected", uptime: process.uptime() });
      return;
    }

    // GET /items
    if (req.method === "GET" && pathname === "/items") {
      const { rows } = await pool.query(
        "SELECT id, name, completed, created_at FROM items ORDER BY id ASC;"
      );
      sendJson(res, 200, { count: rows.length, data: rows });
      return;
    }

    // POST /items
    if (req.method === "POST" && pathname === "/items") {
      const body = await parseJsonBody(req);
      if (!body.name || typeof body.name !== "string" || !body.name.trim()) {
        sendJson(res, 400, { error: "Field 'name' is required and must be a non-empty string" });
        return;
      }

      const { rows } = await pool.query(
        `INSERT INTO items (name, completed)
         VALUES ($1, $2)
         RETURNING id, name, completed, created_at;`,
        [body.name.trim(), Boolean(body.completed)]
      );
      sendJson(res, 201, { data: rows[0] });
      return;
    }

    // Routes with /items/:id
    const itemId = getItemId(pathname);
    if (itemId !== null) {
      // GET /items/:id
      if (req.method === "GET") {
        const { rows } = await pool.query(
          "SELECT id, name, completed, created_at FROM items WHERE id = $1;",
          [itemId]
        );
        if (rows.length === 0) {
          sendJson(res, 404, { error: `Item ${itemId} not found` });
          return;
        }
        sendJson(res, 200, { data: rows[0] });
        return;
      }

      // PUT /items/:id
      if (req.method === "PUT") {
        const existingRes = await pool.query(
          "SELECT id, name, completed FROM items WHERE id = $1;",
          [itemId]
        );
        if (existingRes.rows.length === 0) {
          sendJson(res, 404, { error: `Item ${itemId} not found` });
          return;
        }

        const body = await parseJsonBody(req);
        const current = existingRes.rows[0];
        let nextName = current.name;
        let nextCompleted = current.completed;

        if (body.name !== undefined) {
          if (typeof body.name !== "string" || !body.name.trim()) {
            sendJson(res, 400, { error: "Field 'name' must be a non-empty string" });
            return;
          }
          nextName = body.name.trim();
        }
        if (body.completed !== undefined) {
          nextCompleted = Boolean(body.completed);
        }

        const { rows } = await pool.query(
          `UPDATE items
           SET name = $1, completed = $2
           WHERE id = $3
           RETURNING id, name, completed, created_at;`,
          [nextName, nextCompleted, itemId]
        );
        sendJson(res, 200, { data: rows[0] });
        return;
      }

      // DELETE /items/:id
      if (req.method === "DELETE") {
        const { rows } = await pool.query(
          "DELETE FROM items WHERE id = $1 RETURNING id, name, completed, created_at;",
          [itemId]
        );
        if (rows.length === 0) {
          sendJson(res, 404, { error: `Item ${itemId} not found` });
          return;
        }
        sendJson(res, 200, { deleted: rows[0] });
        return;
      }
    }

    sendJson(res, 404, { error: "Not Found" });
  } catch (err) {
    if (err.message === "Payload too large") {
      sendJson(res, 413, { error: err.message });
      return;
    }
    if (err.message === "Invalid JSON" || err instanceof SyntaxError) {
      sendJson(res, 400, { error: "Invalid JSON" });
      return;
    }
    console.error("Database / Server error:", err);
    sendJson(res, 500, { error: "Internal Server Error" });
  }
});

(async () => {
  try {
    await initDb();
    server.listen(PORT, HOST, () => {
      console.log(`Server running at http://${HOST}:${PORT}`);
    });
  } catch (err) {
    console.error("Failed to initialize database:", err);
    process.exit(1);
  }
})();