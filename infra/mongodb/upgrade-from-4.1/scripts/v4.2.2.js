// The 4.2.2 release notes hold this change; the migrations folder does not.
const dbName = "featbit";
db = db.getSiblingDB(dbName);

// https://github.com/featbit/featbit/pull/709
db.Policies.updateOne(
    { name: "Administrator", type: "SysManaged", "statements.actions": { $ne: "UpdateOrgDefaultUserPermissions" } },
    {
        $push: {
            statements: {
                _id: UUID().toString().split('"')[1],
                resourceType: "organization",
                effect: "allow",
                actions: ["UpdateOrgDefaultUserPermissions"],
                resources: ["organization/*"]
            }
        }
    }
);
