/** Shared seed list — used by server.js on first connect and by `npm run seed` */
module.exports.SEED_PROBLEMS = [
  {
    slug: "sum-array",
    title: "Sum of Array",
    difficulty: "easy",
    description:
      "Read an integer **n** on the first line, then **n** integers on the second line (space-separated).\n\nPrint a single integer: the sum of all numbers.",
    tags: ["array", "math", "warmup"],
    constraints: ["1 ≤ n ≤ 10⁴", "Each value fits in 32-bit signed int"],
    examples: [
      { input: "3\n1 2 3", output: "6", explanation: "1 + 2 + 3 = 6" },
      { input: "1\n42", output: "42", explanation: "Single element" },
    ],
    testCases: [
      { input: "3\n1 2 3", output: "6" },
      { input: "1\n42", output: "42" },
      { input: "4\n10 20 30 40", output: "100" },
      { input: "2\n-5 5", output: "0" },
    ],
    starterCode: {
      javascript:
        `const n = parseInt(input(), 10);\nconst nums = input().split(/\\s+/).map(Number);\n// print the sum\nconsole.log(0);\n`,
    },
    timeLimitMinutes: 15,
    order: 1,
  },
  {
    slug: "reverse-string",
    title: "Reverse a String",
    difficulty: "easy",
    description:
      "Read one line **s** from stdin. Print **s** reversed (character by character).\n\nThe string may contain spaces.",
    tags: ["string", "two-pointers"],
    constraints: ["1 ≤ |s| ≤ 1000"],
    examples: [
      { input: "hello", output: "olleh", explanation: "" },
      { input: "a", output: "a", explanation: "" },
    ],
    testCases: [
      { input: "hello", output: "olleh" },
      { input: "a", output: "a" },
      { input: "code sync", output: "cnys edoc" },
      { input: "12345", output: "54321" },
    ],
    starterCode: {
      javascript:
        `const s = input();\n// print reversed\nconsole.log("");\n`,
    },
    timeLimitMinutes: 15,
    order: 2,
  },
  {
    slug: "fizz-buzz-line",
    title: "Fizz Buzz (single line)",
    difficulty: "medium",
    description:
      "Read integer **n** from the first line. Print **one line** with integers **1** through **n**, separated by a **single space**.\n\n- Multiple of **3** → `Fizz`\n- Multiple of **5** → `Buzz`\n- Multiple of **both** → `FizzBuzz`\n- Otherwise print the number",
    tags: ["simulation", "classic"],
    constraints: ["1 ≤ n ≤ 50"],
    examples: [
      { input: "5", output: "1 2 Fizz 4 Buzz", explanation: "Classic FizzBuzz up to 5" },
    ],
    testCases: [
      { input: "5", output: "1 2 Fizz 4 Buzz" },
      { input: "3", output: "1 2 Fizz" },
      { input: "15", output: "1 2 Fizz 4 Buzz Fizz 7 8 Fizz Buzz 11 Fizz 13 14 FizzBuzz" },
    ],
    starterCode: {
      javascript:
        `const n = parseInt(input(), 10);\nconst parts = [];\nfor (let i = 1; i <= n; i++) {\n  parts.push(String(i));\n}\nconsole.log(parts.join(" "));\n`,
    },
    timeLimitMinutes: 25,
    order: 3,
  },
  {
    slug: "find-maximum",
    title: "Find Maximum",
    difficulty: "easy",
    description:
      "First line: integer **n**. Second line: **n** integers separated by spaces.\n\nPrint the **largest** integer.",
    tags: ["array"],
    constraints: ["1 ≤ n ≤ 10⁴"],
    examples: [
      { input: "4\n3 1 4 1", output: "4", explanation: "" },
    ],
    testCases: [
      { input: "4\n3 1 4 1", output: "4" },
      { input: "1\n-99", output: "-99" },
      { input: "5\n10 20 30 40 50", output: "50" },
    ],
    starterCode: {
      javascript:
        `const n = parseInt(input(), 10);\nconst nums = input().split(/\\s+/).map(Number);\nconsole.log(nums[0]);\n`,
    },
    timeLimitMinutes: 15,
    order: 4,
  },
  {
    slug: "vowel-count",
    title: "Count Vowels",
    difficulty: "medium",
    description:
      "Read one line **s** (lowercase English letters only). Print the number of vowels **a, e, i, o, u** in **s**.",
    tags: ["string"],
    constraints: ["1 ≤ n ≤ 2000"],
    examples: [
      { input: "hello", output: "2", explanation: "e and o" },
      { input: "xyz", output: "0", explanation: "" },
    ],
    testCases: [
      { input: "hello", output: "2" },
      { input: "xyz", output: "0" },
      { input: "aeiou", output: "5" },
      { input: "programming", output: "3" },
    ],
    starterCode: {
      javascript:
        `const s = input();\nlet count = 0;\n// count a,e,i,o,u\nconsole.log(count);\n`,
    },
    timeLimitMinutes: 20,
    order: 5,
  },
];
