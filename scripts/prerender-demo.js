#!/usr/bin/env node
// Writes the server-rendered table into demo.html, the same way a CMS
// page renderer would: WWXDynamicTable.renderToString(config).
// Usage: node scripts/prerender-demo.js
"use strict";
var fs = require("fs");
var path = require("path");
var WWXDynamicTable = require("../dynamic-table.js");

var root = path.join(__dirname, "..");
var config = JSON.parse(fs.readFileSync(path.join(root, "demo.config.json"), "utf8"));
var demoPath = path.join(root, "demo.html");
var demo = fs.readFileSync(demoPath, "utf8");

var re = /(<!-- WWX:example-1[^\n]*-->\n)[\s\S]*?(<!-- \/WWX:example-1 -->)/;
if (!re.test(demo)) throw new Error("demo.html: WWX:example-1 markers not found");
var html = WWXDynamicTable.renderToString(config);
demo = demo.replace(re, function (_, open, close) {
  return open + html + "\n" + close;
});
fs.writeFileSync(demoPath, demo);
console.log("demo.html: wrote " + html.length + " bytes of table markup");
