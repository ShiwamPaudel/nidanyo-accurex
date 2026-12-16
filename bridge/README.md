# Nidanyo Bridge

A small program that runs on the lab PC the analyzers and label printers are cabled to. It talks to the instruments in their own protocol and to Nidanyo LIS over HTTPS. Only outbound connections are used, so no router or firewall changes are needed.

```
 Analyzer ──RS-232 / TCP──▶  Nidanyo Bridge (lab PC)  ──HTTPS──▶  Nidanyo LIS
 Label printer ◀──USB / 9100──┘    ▲ http://127.0.0.1:9750 (browser on the same PC)
```

## What it does

| | |
|---|---|
| **Protocols** | ASTM E1381 / E1394 (CLSI LIS01-A2 / LIS2-A2), HL7 v2.x over MLLP |
| **Connections** | RS-232 serial (COM port), TCP client (bridge connects to the analyzer), TCP server (the analyzer connects to the bridge) |
| **Bi-directional** | *Host query*: the analyzer reads the tube barcode and asks for its tests; the bridge answers from the LIS. *Batch*: the bridge pushes the bench's pending tubes ahead. |
| **Results** | Sent to the LIS by barcode, mapped to LIS tests by channel code, unit-converted, flagged, auto-verified if enabled |
| **QC** | Control sample IDs (QC prefix or lot number) go to Levey-Jennings / Westgard in the LIS |
| **Offline** | If the internet drops, results queue in `data/queue.jsonl` and are sent when the connection returns |
| **Labels** | Raw ZPL / TSPL printing for the browser on this PC: one click, no print dialog |

## Install (Windows)

1. Install **Node.js 18 LTS or newer** from nodejs.org.
2. Copy this `bridge` folder to `C:\nidanyo-bridge`.
3. For serial (COM port) analyzers only, open a terminal in that folder and run `npm install serialport`.
4. In Nidanyo LIS, sign in as Super Admin, go to **Interfacing → Register bridge** and copy the key. It is shown only once.
5. Copy `config.example.json` to `config.json`. Set `server` to the LIS address and `key` to the bridge key.
6. Test it: `node src/index.js`. The bridge shows as **online** in the LIS within 30 seconds.
7. Install it as a service so it starts with Windows, using [NSSM](https://nssm.cc):
   ```
   nssm install NidanyoBridge "C:\Program Files\nodejs\node.exe" "C:\nidanyo-bridge\src\index.js"
   nssm set NidanyoBridge AppDirectory C:\nidanyo-bridge
   nssm start NidanyoBridge
   ```

## Connect an analyzer

1. In the LIS, add the analyzer and choose its protocol, the bridge PC, and its connection (COM port and baud rate, or IP address and port).
2. On the analyzer's LIS / host settings screen, set the same values. Turn on **host query** (sometimes called "query mode" or "bidirectional"). The barcode is the sample ID.
3. Map the channels. Use **Auto-map bench tests**, then check each code against the analyzer's own test list (its LIS manual or its *Test settings → Host code* screen).
4. Use **Test the link** to send a host query, then a simulated result.
5. Run a real tube.

The bridge reloads its settings from the LIS every minute, so changes need no restart.

### Driver options (per analyzer, JSON)

| Option | Use |
|---|---|
| `sampleIdField` | ASTM: O-record field holding the barcode (default `3`; some instruments use `4`). HL7: `"OBR-3"` (default), `"OBR-2"`, `"PID-3"`, `"SPM-2"` |
| `testCodeComponent` | Component of the test-code field to use. ASTM R-3 defaults to the 4th (`^^^GLU`). HL7 OBX-3 defaults to the 1st; Mindray haematology needs `2` (`6690-2^WBC^LN`) |
| `queryReply` | HL7 only: `"orm"` (default) or `"dsr"` (Mindray BS chemistry: QCK^Q02 + DSR^Q03) |
| `encoding` | `"latin1"` (ASTM default) or `"utf8"` |
| `verifyChecksum` | `false` for instruments that send bad ASTM checksums |
| `sender` | ASTM H-record sender name, if the analyzer requires a specific one |
| `trace` | `true` logs every byte both ways. Use it while commissioning |
| `dataBits`, `stopBits`, `parity` | Serial line settings (default 8-N-1) |

Commissioning notes for each model are a good habit. The first run of every new analyzer model should be watched with `trace: true`.

## Label printers

Add printers to `config.json`:

```json
"printers": {
  "labels": { "type": "windows", "share": "\\localhost\ZebraLabels" },
  "front-desk": { "type": "tcp", "host": "192.168.1.60", "port": 9100 }
}
```

- **USB printer:** install its Windows driver, share it (*Printer properties → Sharing*), and use the share name.
- **Network printer:** use its IP address on port 9100.
- **In the LIS:** signed in as Super Admin, go to *Settings → Labels & Printing* and choose *Direct (Nidanyo Bridge)*, the printer language (ZPL for Zebra; TSPL for TSC, Xprinter or Gprinter) and the printer name.

`allowedOrigins` lists the web addresses allowed to print through this PC. The LIS server address is always allowed.

## Test without an instrument

```
node tools/selftest.js                                  # protocol tests
node tools/simulate-analyzer.js --listen 5100           # fake analyzer (bridge: TCP client → 127.0.0.1:5100)
   > scan S-000123                                      # host query → order → results
   > result S-000123 GLU=5.4 CREA=88
   > qc QC-L1 GLU=5.6
node tools/simulate-analyzer.js --listen 5200 --hl7     # the same over HL7
```

## Files

- `data/logs/bridge-YYYY-MM-DD.log`: everything the bridge did.
- `data/queue.jsonl`: results waiting for the internet.
- `data/rejected.jsonl`: results the server refused (for example, analyzer not assigned), kept for review.
- The local status page is http://127.0.0.1:9750/status.
