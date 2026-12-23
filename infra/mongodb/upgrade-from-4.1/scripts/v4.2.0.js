// Corrected version of db-migration.js from the upstream 4.2.0 release.
// Upstream assigns instead of comparing project.organizationId and env.projectId, so a policy could get the key
// of a project or environment it never named, and it fails on a segment whose environment is gone.
// Access tokens hold the same resource names as policies; upstream leaves them unmigrated.
const dbName = "featbit";
db = db.getSiblingDB(dbName);

const slugify = str => str
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
const same = (a, b) => a != null && b != null && a.toString() === b.toString();

// https://github.com/featbit/featbit/pull/689
const usedOrgKeys = new Set();
db.Organizations.find({}).sort({ createdAt: 1, _id: 1 }).forEach(org => {
    const base = org.key || slugify(org.name);
    if (!base) {
        throw new Error(`Organization ${org._id} has a name without latin letters or digits; set its key by hand`);
    }
    let key = base;
    for (let i = 2; usedOrgKeys.has(key); i++) {
        key = `${base}-${i}`;
    }
    usedOrgKeys.add(key);
    db.Organizations.updateOne({ _id: org._id }, { $set: { key } });
});

const organizations = db.Organizations.find({}).toArray();
const projects = db.Projects.find({}).toArray();
const environments = db.Environments.find({}).toArray();

// https://github.com/featbit/featbit/pull/641
db.Segments.find({ type: { $exists: false } }).forEach(segment => {
    const env = environments.find(e => same(e._id, segment.envId));
    const project = env && projects.find(p => same(p._id, env.projectId));
    const org = project && organizations.find(o => same(o._id, project.organizationId));
    if (!org) {
        print(`WARN segment ${segment._id} "${segment.name}" belongs to no environment, removing it from the copy`);
        db.Segments.deleteOne({ _id: segment._id });
        return;
    }

    db.Segments.updateOne({ _id: segment._id }, {
        $set: {
            workspaceId: org.workspaceId,
            scopes: [`organization/${org.key}:project/${project.key}:env/${env.key}`],
            type: "environment-specific"
        }
    });
});

// https://github.com/featbit/featbit/pull/691
function toKeys(resource, organizationId) {
    const parts = resource.split(":");
    const projectPart = parts.find(x => x.startsWith("project/"));
    if (!projectPart || projectPart.includes("*")) {
        return resource;
    }
    const projectName = projectPart.slice("project/".length);

    const candidates = projects.filter(p => same(p.organizationId, organizationId));
    const project = candidates.find(p => p.name === projectName) ?? candidates.find(p => p.key === projectName);
    if (!project) {
        print(`WARN no project for resource "${resource}", left as is`);
        return resource;
    }

    return parts.map(part => {
        if (part.startsWith("project/")) {
            return `project/${project.key}`;
        }
        if (part.startsWith("env/")) {
            const envName = part.slice("env/".length);
            if (envName.includes("*")) {
                return part;
            }
            const envs = environments.filter(e => same(e.projectId, project._id));
            const env = envs.find(e => e.name === envName) ?? envs.find(e => e.key === envName);
            if (!env) {
                print(`WARN no environment for resource "${resource}", left as is`);
                return part;
            }
            return `env/${env.key}`;
        }
        return part;
    }).join(":");
}

const withKeys = (statements, organizationId) => (statements ?? []).map(s => ({
    ...s,
    resources: (s.resources ?? []).map(r => toKeys(r, organizationId))
}));

db.Policies.find({ organizationId: { $ne: null } }).forEach(policy =>
    db.Policies.updateOne({ _id: policy._id }, { $set: { statements: withKeys(policy.statements, policy.organizationId) } })
);
db.AccessTokens.find({ "permissions.0": { $exists: true } }).forEach(token =>
    db.AccessTokens.updateOne({ _id: token._id }, { $set: { permissions: withKeys(token.permissions, token.organizationId) } })
);
