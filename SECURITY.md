# Security and privacy

Report sensitive issues privately to the repository owner through a private security advisory if enabled. Avoid public reports containing rider data or credentials. Include the version, affected platform, impact and a minimal reproduction with synthetic records.

Keep identity provider secrets, the vault key, signing materials, database exports and recordings outside the repository. The app API and MCP use separate OAuth grants. The MCP grant can read training and activity summaries and edit workouts and calendar entries. It cannot manage account connections or Intervals.icu credentials.

Before publishing, review the full Git history and release assets for private configuration, personal data and signing materials. Check dependency and artwork licenses, select a project license, enable private vulnerability reporting and review dependency advisories. Use a clean distribution repository if historical data should stay private.
