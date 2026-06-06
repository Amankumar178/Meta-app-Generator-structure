import { validateAndNormalizeConfig, validateAndNormalizeRecord } from './runtime/schemaValidator.js';

console.log('=== TEST 1: Broken / Incomplete Configuration Resilience ===');
const brokenConfig = {
  // appName is missing
  theme: {
    // missing background and logoText
    primary: "#6366f1"
  },
  collections: [
    {
      // name has illegal characters
      name: "My Projects & Tasks!",
      fields: [
        { name: "title", type: "text", required: true },
        { name: "budget", type: "number", default: 100 },
        { name: "status", type: "select" }, // missing options list
        { name: "approved", type: "unknown_type" } // unknown type
      ]
    }
  ],
  // views is missing completely - should auto-generate
};

const { config, warnings } = validateAndNormalizeConfig(brokenConfig);
console.log('Normalized Config Result:');
console.log(JSON.stringify(config, null, 2));
console.log('\nGenerated Warnings during config normalization:');
warnings.forEach((w, idx) => console.log(`${idx + 1}. ${w}`));

console.log('\n=== TEST 2: Record Validation & Coercion Resilience ===');
const collectionSchema = config.collections[0]; // "my_projects___tasks_" collection

// Payload with missing required field, type mismatch (string for number), unknown select option, and extra column
const badPayload = {
  // title (required) is missing
  budget: "250.75", // string instead of number
  status: "Archived", // not a valid option
  approved: "true", // string for boolean
  extraField: "This field is not in schema" // unknown column
};

const { record, warnings: recordWarnings } = validateAndNormalizeRecord(collectionSchema, badPayload);
console.log('Normalized Record Result:');
console.log(JSON.stringify(record, null, 2));
console.log('\nGenerated Warnings during record validation:');
recordWarnings.forEach((w, idx) => console.log(`${idx + 1}. ${w}`));

console.log('\n=== Verification completed successfully ===');
