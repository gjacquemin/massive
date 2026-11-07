const test = require("node:test");
const assert = require("node:assert/strict");
const { videoCSV, columns } = require("../src/core/csv.cjs");
test("CSV : Excel, accents, caractères spéciaux, mesures et pistes multiples", () => {
  const csv = videoCSV([
    {
      path: "/vidéos/test.mp4",
      name: "test.mp4",
      size: 1048576,
      duration: 61.25,
      bitRate: 1000000,
      width: 1920,
      height: 1080,
      tags: { title: 'Été; "Paris"\n2026' },
      video: {
        codec_name: "h264",
        avg_frame_rate: "30000/1001",
        bit_rate: "900000",
      },
      audio: [
        { codec_name: "aac", sample_rate: "48000", channels: 2 },
        { codec_name: "mp3", sample_rate: "44100", channels: 1 },
      ],
      streams: [],
    },
  ]);
  assert.ok(csv.startsWith('\uFEFF"Titre";'));
  assert.ok(csv.includes('"Été; ""Paris""\n2026"'));
  assert.ok(csv.includes('"61,25"'));
  assert.ok(csv.includes('"00:01:01.250"'));
  assert.ok(csv.includes('"1000";"900";"h264"'));
  assert.ok(csv.includes('"29,97"'));
  assert.ok(csv.includes('"aac | mp3"'));
  assert.ok(csv.includes('"48000 | 44100"'));
  assert.equal(columns.length, 30);
});
test("CSV : formules neutralisées, informations absentes et erreurs conservées", () => {
  const csv = videoCSV([
    {
      path: "/test.mp4",
      tags: { title: "=1+1" },
      error: "Fichier introuvable",
    },
  ]);
  assert.ok(csv.includes('"\'=1+1"'));
  assert.ok(csv.includes('"Fichier introuvable"'));
  assert.ok(!csv.includes("NaN"));
  assert.ok(!csv.includes("undefined"));
});
