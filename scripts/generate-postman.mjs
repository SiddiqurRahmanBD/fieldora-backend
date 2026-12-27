import { writeFile } from "node:fs/promises";
import { openApiDocument } from "../dist/openapi/index.js";

const doc = openApiDocument;

function resolveRef(ref) {
  if (typeof ref !== "string" || !ref.startsWith("#/")) return undefined;
  return ref
    .slice(2)
    .split("/")
    .reduce((acc, part) => acc?.[part.replaceAll("~1", "/").replaceAll("~0", "~")], doc);
}

const groups = new Map();
for (const tag of doc.tags ?? []) {
  groups.set(tag.name, []);
}

let totalOps = 0;
for (const [path, pathItem] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(pathItem)) {
    if (!["get", "post", "put", "patch", "delete", "options", "head"].includes(method)) continue;
    totalOps += 1;
    const tag = op.tags?.[0] ?? "General";
    if (!groups.has(tag)) groups.set(tag, []);

    const rawPath = path.replaceAll("{", ":").replaceAll("}", "");
    const pathSegments = rawPath.split("/").filter(Boolean);
    const params = (op.parameters ?? [])
      .map((param) => (param.$ref ? resolveRef(param.$ref) : param))
      .filter(Boolean);

    const query = params
      .filter((param) => param.in === "query")
      .map((param) => ({
        key: param.name,
        value: param.schema?.default !== undefined ? String(param.schema.default) : "",
        disabled: !param.required,
        description: param.description ?? "",
      }));

    const variable = params
      .filter((param) => param.in === "path")
      .map((param) => ({
        key: param.name,
        value: "",
        description: param.description ?? "",
      }));

    const header = params
      .filter((param) => param.in === "header")
      .map((param) => ({
        key: param.name,
        value: "",
        description: param.description ?? "",
      }));

    const needsBearer = (op.security ?? []).some((scheme) => "BearerAccessToken" in scheme);
    let body;
    if (op.requestBody?.content?.["application/json"]) {
      header.push({ key: "Content-Type", value: "application/json" });
      body = { mode: "raw", raw: "{}", options: { raw: { language: "json" } } };
    } else if (op.requestBody?.content?.["multipart/form-data"]) {
      body = { mode: "formdata", formdata: [{ key: "file", type: "file", src: "" }] };
    }

    const request = {
      method: method.toUpperCase(),
      header,
      url: {
        raw:
          "{{baseUrl}}" +
          rawPath +
          (query.length ? `?${query.map((item) => `${item.key}=${item.value}`).join("&")}` : ""),
        host: ["{{baseUrl}}"],
        path: pathSegments,
        ...(query.length ? { query } : {}),
        ...(variable.length ? { variable } : {}),
      },
      description: [
        op.summary,
        op.description,
        op["x-required-roles"] ? `Roles: ${op["x-required-roles"].join(", ")}` : "",
      ]
        .filter(Boolean)
        .join("\n\n"),
      ...(needsBearer
        ? {
            auth: {
              type: "bearer",
              bearer: [{ key: "token", value: "{{accessToken}}", type: "string" }],
            },
          }
        : { auth: { type: "noauth" } }),
      ...(body ? { body } : {}),
    };

    groups.get(tag).push({
      name: op.summary || op.operationId || `${method.toUpperCase()} ${path}`,
      request,
      response: Object.entries(op.responses ?? {}).map(([code, response]) => {
        const resolved = response.$ref ? resolveRef(response.$ref) : response;
        return {
          name: `${code} ${resolved?.description ?? ""}`.trim(),
          code: Number(code),
          status: code,
        };
      }),
    });
  }
}

const collection = {
  info: {
    name: doc.info.title,
    description: doc.info.description,
    schema: "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
  },
  variable: [
    { key: "baseUrl", value: "http://localhost:3000", type: "string" },
    { key: "accessToken", value: "", type: "string" },
  ],
  item: [...groups.entries()]
    .filter(([, items]) => items.length > 0)
    .map(([name, item]) => ({ name, item })),
};

await writeFile(
  "docs/Fieldora.postman_collection.json",
  `${JSON.stringify(collection, null, 2)}\n`,
  "utf8",
);
console.log(JSON.stringify({ totalOps, folders: collection.item.length }));
