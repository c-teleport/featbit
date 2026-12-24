// Compares the upgraded copy with its source. Run through run.sh, which sets SOURCE_DB and TARGET_DB.
const source = db.getSiblingDB(process.env.SOURCE_DB);
const target = db.getSiblingDB(process.env.TARGET_DB);
const problems = [];
const check = (ok, message) => ok || problems.push(message);

const envIds = source.Environments.distinct("_id");
const sourceSegments = source.Segments.find({ envId: { $in: envIds } }).toArray();
const expected = {
    Segments: sourceSegments.length,
    WorkspaceUsers: source.Users.aggregate([{ $group: { _id: { w: "$workspaceId", e: "$email" } } }]).toArray().length,
    Users: source.Users.distinct("email").length
};
for (const name of ["Workspaces", "Organizations", "Projects", "Environments", "FeatureFlags", "FlagRevisions", "Policies",
    "MemberPolicies", "OrganizationUsers", "Groups", "GroupMembers", "AccessTokens", "RelayProxies", "Webhooks",
    "FlagSchedules", "FlagDrafts", "FlagChangeRequests", "Triggers", "AuditLogs", "EndUsers", "EndUserProperties"]) {
    expected[name] = source[name].countDocuments();
}
for (const [name, count] of Object.entries(expected)) {
    const actual = target[name].countDocuments();
    print(`${actual === count ? "ok  " : "FAIL"} ${name}: ${actual} of ${count}`);
    check(actual === count, `${name}: expected ${count}, found ${actual}`);
}

// What an SDK evaluates must be the same field by field.
function compare(name, docs, fields) {
    const pick = doc => EJSON.stringify(fields.map(f => doc?.[f] ?? null));
    const changed = docs.filter(doc => pick(doc) !== pick(target[name].findOne({ _id: doc._id })));
    print(`${changed.length ? "FAIL" : "ok  "} ${name}: ${docs.length - changed.length} of ${docs.length} evaluate the same`);
    changed.forEach(doc => check(false, `${name} ${doc._id} "${doc.name}" changed`));
}
compare("FeatureFlags", source.FeatureFlags.find({}).toArray(), ["envId", "key", "variationType", "variations", "targetUsers",
    "rules", "isEnabled", "disabledVariationId", "fallthrough", "exptIncludeAllTargets", "isArchived"]);
compare("Segments", sourceSegments, ["envId", "included", "excluded", "rules", "isArchived"]);
compare("Environments", source.Environments.find({}).toArray(), ["projectId", "key", "secrets"]);

const orgKeys = target.Organizations.distinct("key").filter(Boolean);
check(orgKeys.length === expected.Organizations, "organization keys are missing or not unique");
check(target.Segments.countDocuments({ $or: [{ workspaceId: null }, { type: null }, { key: null }, { "scopes.0": { $exists: false } }] }) === 0,
    "some segments have no workspace, type, key or scope");
check(target.Policies.countDocuments({ key: null }) === 0, "some policies have no key");
check(target.Policies.countDocuments({ statements: { $elemMatch: { _id: null } } }) === 0, "some policy statements have no id");
check(target.RelayProxies.countDocuments({ scopes: { $elemMatch: { $not: /^[0-9a-f-]{36}$/ } } }) === 0, "some relay proxy scopes are not environment ids");

if (problems.length) {
    throw new Error(`Verification failed:\n${problems.join("\n")}`);
}
print("Verification passed");
