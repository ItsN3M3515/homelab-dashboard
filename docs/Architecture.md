# Architecture

[Project overview](../README.md) · [Delivery and quality](Delivery.md) · [Security](../SECURITY.md)

The home server runs a Go application with a vanilla JavaScript interface. The private dashboard aggregates machine and service health, shows when it last checked, and offers selected maintenance and power controls. Access to those controls stays on the private network.

```mermaid
flowchart LR
    Lab[Home lab devices and services] --> App[Private Go dashboard]
    App --> Publisher[Snapshot filter and privacy check]
    Publisher --> Branch[Generated Pages branch]
    Branch --> Pages[GitHub Pages]
    Pages --> Reader[Public read-only dashboard]
```

1. The publisher reads the private status data locally on the home server.
2. It selects fields for public display and rejects a snapshot if its privacy checks fail.
3. GitHub Pages serves the last published static files and snapshot independently of the home server’s power state.
4. The browser renders the saved data and rejects dashboard control requests. The timestamp records when the data was captured. It cannot establish whether the home server or any individual service is reachable now.

The public repository documents the design and hosts the published output. Private source history, configuration and operational runbooks remain in the home lab.
