#!/usr/bin/env python3
"""Entrypoint for the `s3_cleanup.yml` GitHub Actions workflow."""
from bot.s3_cleanup import main

if __name__ == "__main__":
    main()
