FROM erlang:27

RUN apt-get update && apt-get install -y --no-install-recommends curl && \
    curl -sSL https://s3.amazonaws.com/rebar3/rebar3 -o /usr/local/bin/rebar3 && \
    chmod +x /usr/local/bin/rebar3 && \
    rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy dependency spec first for layer caching
COPY rebar.config rebar.lock* ./
RUN rebar3 get-deps

COPY apps/ apps/
COPY config/ config/

RUN rebar3 release

# The release start script cds to the release root before starting Erlang,
# so "./data/glack.db" resolves relative to that directory.
# Symlink it to /data so the volume mount lands in the right place.
RUN ln -sf /data /app/_build/default/rel/glack_gateway/data

EXPOSE 8180

CMD ["/app/_build/default/rel/glack_gateway/bin/glack_gateway", "foreground"]
