# Build from infra/mongodb: docker build -f upgrade-from-4.1/Dockerfile .
FROM mongo:7.0.28-jammy

COPY docker-entrypoint-initdb.d /featbit/docker-entrypoint-initdb.d
COPY upgrade-from-4.1 /featbit/upgrade-from-4.1

USER mongodb
ENV HOME=/tmp
ENTRYPOINT ["/featbit/upgrade-from-4.1/run.sh"]
