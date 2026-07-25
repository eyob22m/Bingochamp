import Database from "better-sqlite3";

const db = new Database("/app/data/settings.db");
const row = db.prepare("SELECT value_json FROM settings WHERE key = ?").get("voiceCallouts");
const v = JSON.parse(row.value_json);
v.enabled = true;
v.activeVoiceId = "metaappz-achird";
v.activeGender = "male";
if (!Array.isArray(v.voices)) v.voices = [];
let a = v.voices.find((x) => x.id === "metaappz-achird");
if (!a) {
  a = {
    id: "metaappz-achird",
    label: "Achird — Male (MetaAppz, B1–N33)",
    voiceId: "gemini:Achird",
    gender: "male",
    audioFolder: "metaappz-achird",
    rate: 0,
    pitch: 0,
    volume: 100,
    stylePreset: "custom",
  };
  v.voices.push(a);
} else {
  a.label = "Achird — Male (MetaAppz, B1–N33)";
  a.audioFolder = "metaappz-achird";
  a.rate = 0;
  a.pitch = 0;
}
v.male = a;
db.prepare(
  "UPDATE settings SET value_json = ?, updated_at = ?, updated_by = ? WHERE key = ?"
).run(JSON.stringify(v), Date.now(), "admin-achird", "voiceCallouts");
console.log("active", v.activeVoiceId);
