// Pages has a file-count limit. Group the 20k+ original, location-specific
// cards in 1024 buckets so requests need no font parsing or PNG compression.
import {mkdir, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {assetRoot, directories, openAtlas, renderWeatherPng, weatherSocial} from "../../lib/weather-social.mjs";
import {weatherPlaces} from "../../lib/weather-places.mjs";
import {bucket, cardRoot, unpack} from "../../lib/weather-card-pack.mjs";

const root = process.argv[2] || "public";
const asset = async name => new Response(await readFile(join("site", assetRoot, name)));
const atlas = await openAtlas(await asset("atlas-v1.bin"), await asset("atlas-v1.json"));
const groups = new Map();
for (const route of [...Object.keys(directories), ...weatherPlaces.keys()]) {
  const image = weatherSocial(route);
  if (image.photo) continue;
  const path = bucket(route);
  if (!groups.has(path)) groups.set(path, []);
  groups.get(path).push([route, image]);
}
await mkdir(join(root, cardRoot), {recursive: true});
let count = 0, total = 0;
const queue = groups.entries();
async function generate() {
  for (const [path, records] of queue) {
    let offset = 0;
    const index = [], images = [];
    for (const [route, image] of records) {
      const data = Buffer.from(await (await renderWeatherPng(image, atlas)).arrayBuffer());
      index.push([route, offset, data.length]);
      images.push(data);
      offset += data.length;
    }
    const header = Buffer.from(JSON.stringify(index));
    const length = Buffer.alloc(4);
    length.writeUInt32BE(header.length);
    const pack = Buffer.concat([length, header, ...images]);
    if (pack.length > 2_000_000) throw Error("Oversized weather pack " + path);
    index.forEach(([route], i) => {
      if (!images[i].equals(unpack(pack, route))) throw Error("Mismatched card " + route);
    });
    await writeFile(join(root, path), pack);
    count += images.length;
    total += pack.length;
  }
}
await Promise.all(Array.from({length: 4}, generate));
console.log({count, files: groups.size, bytes: total});
