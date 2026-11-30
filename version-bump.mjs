// "npm version patch|minor|major" -> Version in manifest.json + versions.json nachziehen.
import { readFileSync, writeFileSync } from "fs";

const zielVersion = process.env.npm_package_version;
const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));
const { minAppVersion } = manifest;
manifest.version = zielVersion;
writeFileSync("manifest.json", JSON.stringify(manifest, null, 2) + "\n");

const versionen = JSON.parse(readFileSync("versions.json", "utf8"));
versionen[zielVersion] = minAppVersion;
writeFileSync("versions.json", JSON.stringify(versionen, null, 2) + "\n");
