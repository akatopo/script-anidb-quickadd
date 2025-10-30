import fs from "node:fs/promises";

export async function writeJson(
  data,
  path,
  errorMessage = "Error writing JSON file"
) {
  try {
    return await fs.writeFile(path, JSON.stringify(data, null, 2), "utf8");
  } catch (cause) {
    throw new Error(errorMessage, {
      cause,
    });
  }
}

export async function readJson(path, errorMessage = "Error reading JSON file") {
  try {
    return JSON.parse(await fs.readFile(path, "utf8"));
  } catch (cause) {
    throw new Error(errorMessage, { cause });
  }
}
