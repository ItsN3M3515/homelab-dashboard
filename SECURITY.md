# Security policy

[Project overview](README.md) · [Architecture](docs/Architecture.md) · [Delivery and quality](docs/Delivery.md)

## Public data

The portfolio shows a filtered snapshot of real home lab health and service status. The home server filters the data and checks it before publishing. Private addresses, sign-in details, credentials, and control history belong outside the public repository. The public page refuses control requests and has no access to the private management API.

Public GitHub validation uses read-only repository permissions and public files. It checks for a small set of unintentional disclosure patterns in the snapshot and exercises the public control boundary. The home-lab publisher also checks the snapshot against private configuration values that GitHub never receives.

## Reporting a problem

Use [GitHub private vulnerability reporting](https://github.com/ItsN3M3515/homelab-dashboard/security/advisories/new) for suspected disclosure or bypasses. Include the public URL, when you observed the issue, and the smallest description that lets the maintainer locate it. Keep sensitive values out of reports and public issues. Use the public issue tracker for ordinary documentation and display bugs.
