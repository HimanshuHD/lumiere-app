FROM node:24-alpine
WORKDIR /app
COPY --chown=node:node services/catalog-egress/server.mjs services/catalog-egress/transport.mjs services/catalog-egress/relay.mjs ./services/catalog-egress/
COPY --chown=node:node supabase/functions/opds-fetch/security.ts ./supabase/functions/opds-fetch/
USER node
EXPOSE 10000
CMD ["node", "services/catalog-egress/server.mjs"]
