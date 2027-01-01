// Loads a TypeScript module from src/ for `node --test`, using the TypeScript we already ship.
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");
const ts = require("typescript");

const SRC = path.join(__dirname, "..", "src");
const compilerOptions = {
  module: ts.ModuleKind.CommonJS,
  target: ts.ScriptTarget.ES2020,
  jsx: ts.JsxEmit.ReactJSX,
  esModuleInterop: true,
};

function resolveSource(request, parent) {
  let base = null;
  if (request.startsWith("@/")) base = path.join(SRC, request.slice(2));
  else if (request.startsWith(".")) base = path.resolve(path.dirname(parent.filename), request);
  const candidates = base ? [`${base}.ts`, `${base}.tsx`] : [];
  return candidates.find((file) => fs.existsSync(file));
}

function compile(module, filename) {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions,
    fileName: filename,
  });
  module._compile(outputText, filename);
}

Module._extensions[".ts"] = compile;
Module._extensions[".tsx"] = compile;
const resolveDefault = Module._resolveFilename;
Module._resolveFilename = function resolve(request, parent, ...rest) {
  return resolveSource(request, parent) ?? resolveDefault.call(this, request, parent, ...rest);
};

module.exports = (file) => require(path.join(SRC, file));
