# Contributing to Crank

The React Native player and shared workout model live in `mobile`. Native ride services own timing and Bluetooth. The Worker, MCP tools, upload queue and schema live in `server`.

Run the checks in the [README](README.md#development). Use the simulator and invented data for screenshots. Keep hardware reports specific to the phone OS, trainer model, firmware if known, and the step where the result changed. Remove account identifiers, Bluetooth addresses, health data, authorization URLs and tokens.

For changes to workout controls, check portrait and landscape, a narrow screen, pause and resume, and live status messages. For Android background changes, test with overlay permission denied and allowed, then change the setting mid-ride. For account changes, verify offline recovery, two riders using identical ride IDs, connector revocation and a failed upload.

Include a regression test and describe what you actually verified. Flag any platform or hardware you could not test. Report sensitive findings privately using [SECURITY.md](SECURITY.md).
