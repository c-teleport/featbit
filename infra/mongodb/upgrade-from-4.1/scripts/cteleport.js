// Runs after the upstream migrations.
const dbName = "featbit";
db = db.getSiblingDB(dbName);

// 5.2.0 writes some statement ids as "id" instead of "_id"; statements without a readable id get a new one.
const plainId = value => {
    const match = String(value).match(/[0-9a-f-]{36}/);
    return match ? match[0] : null;
};
db.Policies.find({}).forEach(policy => {
    const statements = policy.statements.map(({ _id, id, ...rest }) => ({ _id: plainId(_id) || plainId(id) || plainId(UUID()), ...rest }));
    db.Policies.updateOne({ _id: policy._id }, { $set: { statements } });
});

// 5.1.0 copies environment ids into relay proxy scopes as UUID("..."), while the application reads plain ids.
db.RelayProxies.find({ "scopes.0": { $exists: true } }).forEach(proxy =>
    db.RelayProxies.updateOne({ _id: proxy._id }, { $set: { scopes: proxy.scopes.map(plainId) } })
);

// Indexes that upstream creates only for a new installation.
db.EndUsers.createIndex({ envId: 1, keyId: 1 });
db.FeatureFlags.createIndex({ createdAt: 1 });
db.FeatureFlags.createIndex({ key: 1 });
db.WebhookDeliveries.createIndex({ startedAt: 1 });

// Every evaluation is stored even when no experiment uses it, so keep a week only.
const week = 7 * 24 * 60 * 60;
db.ExperimentExposureEvents.createIndex({ exposedAt: 1 }, { expireAfterSeconds: week });
db.ExperimentMetricEvents.createIndex({ occurredAt: 1 }, { expireAfterSeconds: week });
