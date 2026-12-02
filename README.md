# HomeLab Dashboard

[![Public checks](https://github.com/ItsN3M3515/homelab-dashboard/actions/workflows/public-checks.yml/badge.svg?branch=project)](https://github.com/ItsN3M3515/homelab-dashboard/actions/workflows/public-checks.yml)

[Open the dashboard](https://itsn3m3515.github.io/homelab-dashboard/) · [Wiki](https://github.com/ItsN3M3515/homelab-dashboard/wiki) · [Releases](https://github.com/ItsN3M3515/homelab-dashboard/releases)

I built this dashboard to see what’s healthy across six home lab devices, which services are available, and how recent the information is. The private app can also wake machines and run selected maintenance tasks. This public version shows a filtered snapshot of real data and refuses control requests.

**Start with the timestamp on the page.** The publisher runs on a 15-minute schedule while the home server is available. GitHub Pages keeps the last snapshot when the server sleeps or publishing is interrupted.

| Area | What you can inspect |
| --- | --- |
| Architecture | [How the private dashboard and public site fit together](docs/Architecture.md) |
| Delivery and quality | [Local release checks, automatic rollback, and GitHub validation](docs/Delivery.md) |
| Security | [Public data rules and private reporting](SECURITY.md) |
| Updates | [Changelog](CHANGELOG.md) and [release history](https://github.com/ItsN3M3515/homelab-dashboard/releases) |

## What runs where

- **Private release pipeline.** The Go backend and vanilla JavaScript interface are checked and built in the home lab. The deployment verifies the new version over the private network and rolls back if it fails to respond as expected.
- **Public publishing.** The home server filters the snapshot and pushes static assets to the Pages publishing branch. GitHub handles Pages deployment.
- **Public checks.** The [public check history](https://github.com/ItsN3M3515/homelab-dashboard/actions/workflows/public-checks.yml?query=branch%3Aproject) shows results for the published snapshot format, the browser-facing controls, and relative documentation links. The [Pages build history](https://github.com/ItsN3M3515/homelab-dashboard/actions/workflows/pages/pages-build-deployment) records static-site deployments.

To follow published changes, open **Watch → Custom → Releases** on this repository, or subscribe to the [release feed](https://github.com/ItsN3M3515/homelab-dashboard/releases.atom).
