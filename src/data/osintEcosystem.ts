/**
 * Curated read-only reference catalog of open-source OSINT and forensic utilities.
 * SENTOOL displays documentation and usage guidance only; it never executes
 * arbitrary external commands automatically.
 */

export interface OsintEcosystemEntry {
  id: string;
  name: string;
  category: string;
  summary: string;
  license: string;
  maintenanceStatus: string;
  officialUrl: string;
  platforms: string;
  dependencies: string;
  installCommand: string;
  usageExample: string;
  securityNote: string;
}

export const OSINT_ECOSYSTEM_CATALOG: OsintEcosystemEntry[] = [
  {
    id: 'sherlock',
    name: 'Sherlock',
    category: 'Username OSINT',
    summary: 'Checks whether a given username appears on hundreds of public social and community sites.',
    license: 'MIT',
    maintenanceStatus: 'Actively maintained',
    officialUrl: 'https://github.com/sherlock-project/sherlock',
    platforms: 'Linux, macOS, Windows (Python 3)',
    dependencies: 'Python 3, requests, httpx',
    installCommand: 'pip install sherlock-project',
    usageExample: 'sherlock octocat',
    securityNote: 'Authorized research only. HTTP 200 never proves account ownership; verify manually and respect site rate limits.',
  },
  {
    id: 'maigret',
    name: 'Maigret',
    category: 'Username OSINT',
    summary: 'Searches for a person by nickname across thousands of sites and enriches found profiles.',
    license: 'MIT',
    maintenanceStatus: 'Actively maintained',
    officialUrl: 'https://github.com/soxoj/maigret',
    platforms: 'Linux, macOS, Windows (Python 3)',
    dependencies: 'Python 3, aiohttp, beautifulsoup4',
    installCommand: 'pip install maigret',
    usageExample: 'maigret octocat --site GitHub',
    securityNote: 'Use only for lawful, authorized research. Do not use results as sole proof of identity; follow each site’s terms.',
  },
  {
    id: 'spiderfoot',
    name: 'SpiderFoot',
    category: 'Automated OSINT',
    summary: 'Automates OSINT collection over IPs, domains, names, and emails via modular data sources.',
    license: 'MIT',
    maintenanceStatus: 'Actively maintained',
    officialUrl: 'https://github.com/smicallef/spiderfoot',
    platforms: 'Linux, macOS, Windows (Python 3)',
    dependencies: 'Python 3, Python packages from requirements.txt',
    installCommand: 'git clone https://github.com/smicallef/spiderfoot.git && cd spiderfoot && pip install -r requirements.txt',
    usageExample: 'python3 sf.py -s example.org -m sfp_dns,sfp_crt',
    securityNote: 'Some modules query third-party APIs with their own terms and rate limits. Enable only modules you are permitted to use.',
  },
  {
    id: 'recon-ng',
    name: 'Recon-ng',
    category: 'Recon Framework',
    summary: 'Modular Web Reconnaissance framework with workspace persistence and API-keyed modules.',
    license: 'GPL-3.0',
    maintenanceStatus: 'Community maintained',
    officialUrl: 'https://github.com/lanmaster53/recon-ng',
    platforms: 'Linux, macOS (Python 3)',
    dependencies: 'Python 3, requests, flask, lxml, dicttoxml',
    installCommand: 'git clone https://github.com/lanmaster53/recon-ng.git && cd recon-ng && pip install -r REQUIREMENTS',
    usageExample: './recon-ng -w mycase',
    securityNote: 'Third-party modules may require API keys and impose quotas. Use only against authorized targets.',
  },
  {
    id: 'theharvester',
    name: 'theHarvester',
    category: 'Email & Subdomain OSINT',
    summary: 'Collects emails, subdomains, hosts, employee names, and open ports from public sources.',
    license: 'GPL-2.0',
    maintenanceStatus: 'Actively maintained',
    officialUrl: 'https://github.com/laramies/theHarvester',
    platforms: 'Linux, macOS, Windows (Python 3)',
    dependencies: 'Python 3, requests, beautifulsoup4, dns-python',
    installCommand: 'pip install theHarvester',
    usageExample: 'theHarvester -d example.org -b all',
    securityNote: 'Public-source collection only; some sources require API keys. Respect rate limits and authorized-scope rules.',
  },
  {
    id: 'h8mail',
    name: 'h8mail',
    category: 'Breach Intelligence',
    summary: 'Checks target emails against public breach data and local breach dumps.',
    license: 'BSD License',
    maintenanceStatus: 'Community maintained',
    officialUrl: 'https://github.com/khast3x/h8mail',
    platforms: 'Linux, macOS, Windows (Python 3)',
    dependencies: 'Python 3, requests, BeautifulSoup4',
    installCommand: 'pip install h8mail',
    usageExample: 'h8mail -t target@example.org',
    securityNote: 'Handle breach data as sensitive personal data. Obtain authorization and avoid unnecessary local storage of plaintext results.',
  },
  {
    id: 'exiftool',
    name: 'ExifTool',
    category: 'Metadata Forensics',
    summary: 'Reads, writes, and edits EXIF, IPTC, XMP, and many other file metadata formats.',
    license: 'GPL-3.0',
    maintenanceStatus: 'Actively maintained',
    officialUrl: 'https://exiftool.org/',
    platforms: 'Linux, macOS, Windows',
    dependencies: 'Perl (standalone builds available)',
    installCommand: 'apt install libimage-exiftool-perl',
    usageExample: 'exiftool -a -u -g1 image.jpg',
    securityNote: 'Prefer read-only inspection on evidence copies. Metadata can be forged and should not be treated as definitive proof.',
  },
  {
    id: 'tesseract',
    name: 'Tesseract OCR',
    category: 'OCR',
    summary: 'Open-source optical character recognition engine supporting many languages including English and Hindi.',
    license: 'Apache-2.0',
    maintenanceStatus: 'Actively maintained',
    officialUrl: 'https://github.com/tesseract-ocr/tesseract',
    platforms: 'Linux, macOS, Windows',
    dependencies: 'C++ runtime, traineddata language packs',
    installCommand: 'apt install tesseract-ocr tesseract-ocr-eng tesseract-ocr-hin',
    usageExample: 'tesseract image.png stdout -l eng+hin',
    securityNote: 'Run locally on private documents. OCR accuracy varies and should be verified against the source image.',
  },
  {
    id: 'ffmpeg',
    name: 'FFmpeg',
    category: 'Media Forensics',
    summary: 'Complete multimedia framework for inspecting, decoding, converting, and extracting frames and audio.',
    license: 'LGPL-2.1-or-later (optional GPL components)',
    maintenanceStatus: 'Actively maintained',
    officialUrl: 'https://ffmpeg.org/',
    platforms: 'Linux, macOS, Windows',
    dependencies: 'System libraries per build',
    installCommand: 'apt install ffmpeg',
    usageExample: 'ffprobe -v error -show_format -show_streams video.mp4',
    securityNote: 'Process only media you are authorized to inspect. Use read-only copies for forensic workflows.',
  },
  {
    id: 'wireshark',
    name: 'Wireshark / tshark',
    category: 'Network & PCAP Analysis',
    summary: 'Network protocol analyzer and CLI packet inspection for offline PCAP/PCAPNG files.',
    license: 'GPL-2.0',
    maintenanceStatus: 'Actively maintained',
    officialUrl: 'https://www.wireshark.org/',
    platforms: 'Linux, macOS, Windows',
    dependencies: 'Qt (GUI), libpcap / Npcap for live capture',
    installCommand: 'apt install wireshark tshark',
    usageExample: 'tshark -r capture.pcap -Y dns -T fields -e ip.src -e dns.qry.name',
    securityNote: 'Capture and inspect traffic only on networks and systems you own or are explicitly authorized to monitor.',
  },
];
