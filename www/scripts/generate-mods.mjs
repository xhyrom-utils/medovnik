#!/usr/bin/env bun
// Regenerate www/public/assets/mods.json (and bundled override icons) from a Modrinth .mrpack.
// Run with `bun run mods:generate [path/to/pack.mrpack]` from www/.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { strFromU8, unzipSync } from "fflate";

const USER_AGENT = "medovnik-www/1.0 (+https://medovnik.xhyrom.dev)";
const scriptDir = dirname(fileURLToPath(import.meta.url));
const wwwDir = resolve(scriptDir, "..");
const defaultPack = join(wwwDir, "public", "downloads", "medovnik-1.0.0.mrpack");
const packPath = resolve(process.argv[2] ?? defaultPack);
const outputPath = join(wwwDir, "public", "assets", "mods.json");
const iconsDir = join(wwwDir, "public", "assets", "mods");

const FALLBACK_ICONS = {
  medovnik_auth: "/assets/art/logo-heart.svg",
};

function iconPathFor(modId, hasEmbeddedIcon) {
  if (hasEmbeddedIcon) return `/assets/mods/${modId}.png`;
  return FALLBACK_ICONS[modId] ?? "/assets/mods/default.svg";
}

function parseJson(bytes, label) {
  try {
    return JSON.parse(strFromU8(bytes));
  } catch (err) {
    throw new Error(`Failed to parse ${label}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function fetchModrinthProjects(ids) {
  const projects = new Map();
  const batchSize = 40;

  for (let i = 0; i < ids.length; i += batchSize) {
    const batch = ids.slice(i, i + batchSize);
    const url = `https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(batch))}`;
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    });
    if (!res.ok) {
      throw new Error(`Modrinth project lookup failed (${res.status}) for batch starting ${batch[0]}`);
    }
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error("Modrinth returned a non-array project response.");
    for (const project of data) {
      if (project && typeof project.id === "string") projects.set(project.id, project);
    }
  }

  return projects;
}

async function main() {
  const archive = unzipSync(new Uint8Array(await readFile(packPath)));
  const indexEntry = archive["modrinth.index.json"];
  if (!indexEntry) throw new Error(`${packPath} has no modrinth.index.json.`);
  const index = parseJson(indexEntry, "modrinth.index.json");
  const files = Array.isArray(index.files) ? index.files : [];

  const projectIds = [];
  const seenProjects = new Set();
  for (const file of files) {
    const url = Array.isArray(file.downloads) ? file.downloads[0] : "";
    const match = typeof url === "string" ? /\/data\/([^/]+)\/versions\//.exec(url) : null;
    if (!match || seenProjects.has(match[1])) continue;
    seenProjects.add(match[1]);
    projectIds.push(match[1]);
  }

  const projects = await fetchModrinthProjects(projectIds);
  const mods = [];
  for (const projectId of projectIds) {
    const project = projects.get(projectId);
    if (!project) throw new Error(`Modrinth project ${projectId} was not returned by the API.`);
    mods.push({
      id: projectId,
      name: String(project.title ?? projectId),
      description: String(project.description ?? ""),
      icon: typeof project.icon_url === "string" && project.icon_url ? project.icon_url : "/assets/mods/default.svg",
      custom: false,
      url: `https://modrinth.com/${project.project_type === "resourcepack" ? "resourcepack" : project.project_type === "shader" ? "shader" : "mod"}/${project.slug ?? projectId}`,
    });
  }

  await mkdir(iconsDir, { recursive: true });
  const overridePrefix = "overrides/mods/";
  const overrideJars = Object.keys(archive)
    .filter((name) => name.startsWith(overridePrefix) && name.endsWith(".jar"))
    .sort();

  for (const jarName of overrideJars) {
    let jarEntries;
    try {
      jarEntries = unzipSync(archive[jarName]);
    } catch {
      console.warn(`Skipping unreadable override jar ${jarName}`);
      continue;
    }
    const metaEntry = Object.keys(jarEntries).find((name) => name === "fabric.mod.json" || name.endsWith("/fabric.mod.json"));
    if (!metaEntry) {
      console.warn(`Skipping ${jarName}: no fabric.mod.json`);
      continue;
    }
    const meta = parseJson(jarEntries[metaEntry], `${jarName} fabric.mod.json`);
    const id = String(meta.id ?? basename(jarName, ".jar"));
    const safeId = id.replace(/[^a-z0-9_-]/gi, "_");
    let icon = iconPathFor(safeId, false);

    let iconField = meta.icon;
    if (iconField && typeof iconField === "object" && !Array.isArray(iconField)) {
      iconField = Object.values(iconField)[0];
    }
    if (typeof iconField === "string" && iconField.trim() !== "") {
      const iconKey = iconField.replace(/^\/+/, "");
      const iconBytes = jarEntries[iconKey];
      if (iconBytes && iconBytes.byteLength > 0) {
        const outName = `${safeId}.png`;
        await writeFile(join(iconsDir, outName), iconBytes);
        icon = `/assets/mods/${outName}`;
      }
    }

    mods.push({
      id,
      name: String(meta.name ?? id),
      description: String(meta.description ?? ""),
      icon,
      custom: true,
      url: null,
    });
  }

  mods.sort((a, b) => {
    if (a.custom !== b.custom) return a.custom ? -1 : 1;
    return a.name.localeCompare(b.name, "en", { sensitivity: "base" });
  });

  const packName = String(index.name ?? "Medovník");
  const payload = {
    pack: {
      name: packName,
      version: String(index.versionId ?? ""),
      minecraft: String(index.dependencies?.minecraft ?? ""),
      fabricLoader: String(index.dependencies?.["fabric-loader"] ?? ""),
      modCount: mods.length,
      downloadUrl: `/downloads/${basename(packPath)}`,
      downloadName: `${packName}.mrpack`,
    },
    mods,
  };

  await writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`);
  console.log(`Wrote ${mods.length} mods (${mods.filter((mod) => mod.custom).length} custom) to ${outputPath}`);
  console.log(`Pack: ${packName} · MC ${payload.pack.minecraft} · Fabric loader ${payload.pack.fabricLoader}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
