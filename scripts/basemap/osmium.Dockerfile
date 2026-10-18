# osmium-tool from the official Debian package, used only to clip the OSM extract.
# Built locally by scripts/basemap/build-basemap.mjs when osmium is not on PATH.
FROM debian:trixie-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends osmium-tool \
  && rm -rf /var/lib/apt/lists/*
ENTRYPOINT ["osmium"]
