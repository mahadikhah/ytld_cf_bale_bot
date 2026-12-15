#!/usr/bin/env python3
"""Entrypoint for the `telegram_transfer_large.yml` GitHub Actions workflow."""
import asyncio

from bot.telegram_download import main

if __name__ == "__main__":
    asyncio.run(main())
