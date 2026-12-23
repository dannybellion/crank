# Security and privacy

Report sensitive issues privately to the repository owner through a private security advisory if enabled. Avoid public reports containing rider data or credentials. Include the version, affected platform, impact and a minimal reproduction with synthetic records.

Keep identity provider secrets, the vault key, signing materials, database exports and recordings outside the repository. The app API and MCP use separate OAuth grants. The MCP grant can read training and activity summaries and edit workouts and calendar entries. It cannot manage account connections or Intervals.icu credentials.
