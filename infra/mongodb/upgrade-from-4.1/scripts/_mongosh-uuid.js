// Loaded before every migration. Upstream scripts expect UUID().toString() to give UUID("..."), as the legacy shell did.
// Current mongosh returns the raw bytes instead, which leaves null ids and unreadable values behind.
const uuidPrototype = Object.getPrototypeOf(UUID());
const originalToString = uuidPrototype.toString;
uuidPrototype.toString = function (...args) {
    return this.sub_type === 4 && args.length === 0 ? `UUID("${this.toUUID()}")` : originalToString.apply(this, args);
};
