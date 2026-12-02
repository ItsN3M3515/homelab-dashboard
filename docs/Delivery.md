# Delivery and quality

[Project overview](../README.md) · [Architecture](Architecture.md) · [Security](../SECURITY.md)

| Stage | Where it runs | Evidence |
| --- | --- | --- |
| Application validation | Home lab | Go static analysis, Go tests with the race detector, and JavaScript tests |
| Private deployment | Home lab | Build and checksum verification, configuration check, versioned installation, and a post-restart check that the expected version responds |
| Private recovery | Home lab | If the new version fails the post-restart check, the deploy script restores the previous release |
| Snapshot publication | Home server | Field filtering and a privacy scan before pushing the generated Pages branch |
| Public deployment | GitHub Pages | [Pages build and deployment history](https://github.com/ItsN3M3515/homelab-dashboard/actions/workflows/pages/pages-build-deployment) |
| Public validation | GitHub Actions | [Public checks](https://github.com/ItsN3M3515/homelab-dashboard/actions/workflows/public-checks.yml) check documentation links, the snapshot contract, and the static app’s response to control requests |

The home lab runs the private release pipeline. Status badges for public workflows give readers independently visible evidence for the public repository. The timestamp above the dashboard gives separate evidence for snapshot freshness.

## Repository layout

- `project` holds project documentation, release notes and the public check workflow.
- `main` contains generated site files. The publisher replaces its history as it sends snapshots.
- The wiki is a quick tour with links to the maintained repository documentation.

## Run the public checks locally

Clone the public repository twice, once for the project files and once for the current generated site:

```sh
git clone --branch project https://github.com/ItsN3M3515/homelab-dashboard.git homelab-project
git clone --depth 1 --branch main https://github.com/ItsN3M3515/homelab-dashboard.git homelab-site
cd homelab-project
python3 scripts/check_public.py ../homelab-site
node --test scripts/public-controls.test.cjs
```

For the Node test, set `PUBLIC_SITE` to the generated site path if it differs from `../homelab-site`. Use Python 3.11 or newer and Node.js 20 or newer.
