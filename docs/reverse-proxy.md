# Reverse proxy and https

ViewLok needs an address of its own (`viewlok.example.com`): it does not run under a path of another site
(`example.com/viewlok`). The whole address goes to its one port.

Set the two public addresses in `docker-compose.yml`, both in https:

```yaml
- SITE_URL=https://viewlok.example.com
- JELLYFIN_PUBLIC_URL=https://jellyfin.example.com
```

Then tell ViewLok which proxy to believe about the members' addresses, with `TRUSTED_PROXIES`. Without it, every member
seems to come from the proxy, and they share one rate limit. A proxy on the same machine, outside Docker, comes
through the gateway of the container's network:

```sh
docker inspect viewlok --format '{{range .NetworkSettings.Networks}}{{.Gateway}} {{end}}'
```

## Caddy

```
viewlok.example.com {
    encode gzip zstd
    reverse_proxy 127.0.0.1:8097
}
```

Caddy sets no limit on a request's size: the intros' videos (up to 200 MB) need nothing more.

## nginx

```nginx
server {
    listen 443 ssl;
    server_name viewlok.example.com;

    ssl_certificate     /etc/letsencrypt/live/viewlok.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/viewlok.example.com/privkey.pem;

    gzip on;
    gzip_proxied any;
    gzip_types application/json;

    # Your site's pictures (Administration › Server › Branding) go through it: up to 4 MB, a third more once encoded.
    client_max_body_size 8m;

    location / {
        proxy_pass http://127.0.0.1:8097;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # The intros' videos (Administration › ViewLok settings › Menu and intros): up to 200 MB each, passed on as they come.
    location = /lokview-api/Intros {
        client_max_body_size 210m;
        proxy_request_buffering off;
        proxy_pass http://127.0.0.1:8097;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

## Content security policy

ViewLok sends its own: scripts from itself alone; calls, pictures and videos from itself, from `JELLYFIN_PUBLIC_URL` and,
for the posters, from TMDB. Do not add one in the proxy. If `JELLYFIN_PUBLIC_URL` is not set, calls may go to any address, since
a member may type theirs: one more reason to set it.
