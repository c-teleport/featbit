#!/usr/bin/env bash
# Copies a FeatBit 4.1.x MongoDB database under a new name and upgrades the copy to the 6.1 schema.
# The source database is only read. Stop the FeatBit API first: later changes to the source are not copied.
set -euo pipefail

: "${MONGO_URI:?connection string without a database name}"
SOURCE_DB="${SOURCE_DB:-featbit}"
TARGET_DB="${TARGET_DB:-featbit_v6}"
export SOURCE_DB TARGET_DB

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
upstream="${UPSTREAM_SCRIPTS:-$here/../docker-entrypoint-initdb.d}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mongo() { mongosh "$MONGO_URI" --quiet --norc "$@"; }

if [[ "$SOURCE_DB" == "$TARGET_DB" ]]; then
  echo "SOURCE_DB and TARGET_DB must differ" >&2
  exit 1
fi

source_flags="$(mongo --eval 'db.getSiblingDB(process.env.SOURCE_DB).FeatureFlags.countDocuments()')"
if [[ ! "$source_flags" =~ ^[1-9][0-9]*$ ]]; then
  echo "No feature flags in $SOURCE_DB, wrong database?" >&2
  exit 1
fi

if [[ "${RESET_TARGET:-}" == "yes" ]]; then
  mongo --eval 'const t = db.getSiblingDB(process.env.TARGET_DB); t.getCollectionNames().forEach(c => t[c].drop());' >/dev/null
fi
if [[ "$(mongo --eval 'db.getSiblingDB(process.env.TARGET_DB).getCollectionNames().length')" != "0" ]]; then
  echo "$TARGET_DB is not empty. Set RESET_TARGET=yes to drop its collections and start again." >&2
  exit 1
fi

# Events holds v4 insights with a short TTL that 6.x cannot read, so it stays in the source.
echo "Copying $SOURCE_DB to $TARGET_DB"
printf 'uri: "%s"\n' "$MONGO_URI" >"$work/tools.yaml"
mongodump --config="$work/tools.yaml" --quiet --db="$SOURCE_DB" --excludeCollection=Events --archive="$work/dump"
mongorestore --config="$work/tools.yaml" --quiet --archive="$work/dump" \
  --nsInclude="$SOURCE_DB.*" --nsFrom="$SOURCE_DB.*" --nsTo="$TARGET_DB.*"

scripts=("$here/scripts/v4.2.0.js" "$here/scripts/v4.2.2.js")
for version in 5.0.4 5.0.5 5.1.0 5.2.0 5.2.1 5.3.0 5.3.2 5.4.0 5.4.1 6.0.0 6.1.0; do
  scripts+=("$upstream/v$version.js")
done
scripts+=("$here/scripts/cteleport.js")

for script in "${scripts[@]}"; do
  name="$(basename "$script")"
  # Every script names its database in one constant; refuse one that does not, it would hit the source.
  if [[ "$(grep -c '^const dbName = "featbit";' "$script")" != "1" ]]; then
    echo "$name does not declare dbName the expected way" >&2
    exit 1
  fi
  sed "s/^const dbName = \"featbit\";/const dbName = \"$TARGET_DB\";/" "$script" >"$work/$name"
  echo "Applying $name"
  mongo --file "$here/scripts/_mongosh-uuid.js" --file "$work/$name"
done

mongo --file "$here/verify.js"
