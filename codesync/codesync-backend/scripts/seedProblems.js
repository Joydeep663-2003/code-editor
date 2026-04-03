/**
 * Inserts seed problems.
 *
 *   npm run seed        → uses MONGODB_URI from .env (usually Atlas)
 *   npm run seed:local  → uses mongodb://127.0.0.1:27017/codesync (Compass localhost)
 *
 * Your app (server.js) only talks to MONGODB_URI. Local Compass stays empty until you
 * either seed with --local OR change .env to point at localhost.
 */
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const mongoose = require("mongoose");
const { SEED_PROBLEMS } = require("../seedProblemsData");

const LOCAL_URI = "mongodb://127.0.0.1:27017/codesync";
const useLocal = process.argv.includes("--local");
const uri = useLocal ? LOCAL_URI : (process.env.SEED_URI || process.env.MONGODB_URI);

const ProblemSchema = new mongoose.Schema({
  slug: { type: String, unique: true, required: true, lowercase: true, trim: true },
  title: { type: String, required: true },
  difficulty: { type: String, enum: ["easy", "medium", "hard"], default: "easy" },
  description: { type: String, required: true },
  tags: [{ type: String }],
  constraints: [{ type: String }],
  examples: [{
    input: { type: String, default: "" },
    output: { type: String, default: "" },
    explanation: { type: String, default: "" },
  }],
  testCases: [{
    input: { type: String, required: true },
    output: { type: String, required: true },
  }],
  starterCode: { type: Object, default: {} },
  timeLimitMinutes: { type: Number, default: 30 },
  order: { type: Number, default: 0 },
});

const Problem = mongoose.models.Problem || mongoose.model("Problem", ProblemSchema);

async function main() {
  if (!uri) {
    console.error("Missing MONGODB_URI in .env (or use npm run seed:local)");
    process.exit(1);
  }
  await mongoose.connect(uri);
  const safe = uri.includes("@") ? uri.replace(/:[^:@/]+@/, ":****@") : uri;
  console.log(useLocal ? "Seeding LOCAL MongoDB (Compass localhost):" : "Seeding:", safe);

  const n = await Problem.countDocuments();
  if (n > 0) {
    console.log(`Already have ${n} problem(s). Skipping seed.`);
    console.log("To re-seed: drop the `problems` collection in Compass, then run npm run seed again.");
    await mongoose.disconnect();
    process.exit(0);
  }

  await Problem.insertMany(SEED_PROBLEMS);
  console.log("Seeded", SEED_PROBLEMS.length, "problems.");
  await mongoose.disconnect();
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
