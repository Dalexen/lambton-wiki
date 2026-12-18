# =============================================================================
# Wiki (codename Lambton) container image. Plain Node.js; the Kiwix reader
# (kiwix-serve) is downloaded by the app itself on first start, into /data.
# =============================================================================
# Small official Node.js image (Alpine Linux).
FROM node:22-alpine
# Run the app from /app.
WORKDIR /app
# Copy the application code (see .dockerignore for what's left out).
COPY app/ /app/
# Settings and the reader program (/data); downloaded books (/library).
RUN mkdir -p /data /library
# The web pages.
EXPOSE 8090
# Ask the app whether it's healthy every 30 seconds.
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8090/health || exit 1
# Start the server.
CMD ["node", "server.js"]
