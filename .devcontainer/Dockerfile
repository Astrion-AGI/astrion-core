FROM mcr.microsoft.com/devcontainers/javascript-node:1-22-bookworm

# GitHub's Codespaces SSH transport requires the daemon to exist in the
# container image. The devcontainer feature configures Codespaces access;
# this image layer guarantees the server package and runtime directory exist.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssh-server \
    && mkdir -p /run/sshd \
    && rm -rf /var/lib/apt/lists/*
