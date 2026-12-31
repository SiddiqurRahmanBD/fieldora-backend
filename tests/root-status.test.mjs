import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { app } from "../dist/app.js";

function requestRoot() {
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Unexpected server address."));
        return;
      }
      http
        .get(`http://127.0.0.1:${address.port}/`, (response) => {
          let body = "";
          response.setEncoding("utf8");
          response.on("data", (chunk) => {
            body += chunk;
          });
          response.on("end", () => {
            server.close(() =>
              resolve({
                statusCode: response.statusCode,
                contentType: response.headers["content-type"] ?? "",
                body,
              }),
            );
          });
        })
        .on("error", (error) => {
          server.close(() => reject(error));
        });
    });
  });
}

test("GET / returns professional HTML server status page", async () => {
  const result = await requestRoot();
  assert.equal(result.statusCode, 200);
  assert.match(result.contentType, /text\/html/i);
  assert.match(result.body, /Fieldora API Server/);
  assert.match(result.body, /Server is running successfully!/);
  assert.match(result.body, /Fieldora Backend/);
  assert.match(result.body, /Online/);
  assert.match(result.body, /\/api\/v1/);
  assert.match(result.body, /\/health/);
  assert.match(result.body, /\/api\/v1\/ready/);
  assert.match(result.body, /Powered by Fieldora — Field Service Management System/);
});
