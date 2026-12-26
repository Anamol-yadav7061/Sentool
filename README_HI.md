# SENTOOL — यूनिवर्सल इंटेलिजेंस और सिक्योरिटी टूलकिट (हिन्दी)

**टैगलाइन:** One Platform. Unlimited Intelligence.  
[Read in English (`README_EN.md`)](./README_EN.md) · [मुख्य `README.md` पर लौटें](./README.md)

## परिचय

SENTOOL एक एकीकृत, लोकल-फर्स्ट और ऑनलाइन-सक्षम OSINT, विज़ुअल इंटेलिजेंस, मीडिया विश्लेषण, नेटवर्क डायग्नोस्टिक्स, डिजिटल फॉरेंसिक्स और डेवलपर टूलकिट है। यह React, TypeScript, Tailwind CSS, Express और बिल्ट-इन SQLite (`node:sqlite`) पर बना है।

## मुख्य विशेषताएँ
- **OSINT Recon (बिना API Key के)**:
  - **Domain Intel**: DNS, SPF/DMARC/DKIM सेलेक्टर, TLS सर्टिफिकेट, `crt.sh` सबडोमेन, `abuse.ch URLhaus` जाँच और ThreatFox / AlienVault OTX / CISA KEV लिंक।
  - **IP & ASN Intel**: रिवर्स PTR, RDAP, `Shodan InternetDB` पैसिव पोर्ट्स/CVE और `RIPEstat` BGP नेटवर्क जानकारी।
  - **Username & Profiles**: पब्लिक हैंडल जाँच और `WhatsMyName`, `Sherlock`, `Maigret`, GitHub लिंक। (ध्यान दें: HTTP `200` मिलना पहचान का प्रमाण नहीं है।)
  - **Email & Org**: सिंटैक्स जाँच, MX/SPF/DMARC/DKIM सेलेक्टर और `Have I Been Pwned` / `h8mail` के आधिकारिक लिंक।
  - **Social Public**: GitHub और Reddit के लिए पब्लिक JSON जाँच और YouTube, X, Instagram, Facebook, LinkedIn, TikTok व Telegram के सीधे ब्राउज़र लिंक।
- **Visual Intelligence**: ड्रैग-एंड-ड्रॉप, अपलोड और क्लिपबोर्ड पेस्ट (`Ctrl+V`)। ऑफलाइन English/Hindi OCR, QR/बारकोड स्कैन, EXIF विश्लेषण और रिवर्स सर्च लिंक (Google Lens, Bing, TinEye, Yandex, Wikimedia Commons, Openverse)।
- **Network & PCAP**: इंटरफेस, DNS/HTTP/TLS जाँच और ऑफलाइन `.pcap` / `.pcapng` पैकेट विश्लेषण।
- **Digital Forensics**: फाइल सिग्नेचर, SHA-256/SHA-512 हैश, डुप्लीकेट पहचान, लॉग/JSON/CSV जाँच और रीड-ओनली Secure Vault।
- **CLI हेल्पर**: `node scripts/sentool-cli.mjs` (`version`, `doctor`, `health`, `hash`, `start`)।

## ऑफलाइन बनाम ऑनलाइन क्षमताएँ
- **100% ऑफलाइन**: लोकल OCR (`eng`/`hin`), इमेज मेटाडेटा/हैश, QR स्कैन, ऑफलाइन PCAP विश्लेषण, फॉरेंसिक हैशिंग, डेवलपर टूल्स और SQLite वॉल्ट।
- **ऑनलाइन (बिना अनिवार्य API Key)**: DNS, RDAP, `crt.sh`, `Shodan InternetDB`, `RIPEstat`, `abuse.ch URLhaus`, GitHub, Reddit और आधिकारिक ब्राउज़र लिंक।

## प्लेटफॉर्म सपोर्ट मैट्रिक्स
| प्लेटफॉर्म | पैकेजिंग | स्थिति / नोट |
|---|---|---|
| **Web / PWA** | इंस्टॉल करने योग्य PWA + localhost | प्रोडक्शन बिल्ड सत्यापित (`dist/`) |
| **Linux / Kali Linux** | `scripts/install-linux.sh`, `.deb`, `.tar.gz` | x86_64 और ARM64 वर्कफ़्लो तैयार |
| **Android Termux** | `scripts/install-termux.sh` | बिना Root के ARM64 localhost मोड |
| **Kali NetHunter** | `scripts/install-nethunter.sh` | बिना Root के ARM64 CLI व वेब मोड |
| **Windows 10/11** | पोर्टेबल `.zip` (`release-windows.yml`) | साइन्ड `.exe`/`.msi` के लिए Tauri/WiX व सर्टिफिकेट आवश्यक |
| **macOS** | पोर्टेबल `.tar.gz` (`release-macos.yml`) | साइन्ड `.dmg` के लिए Apple Developer ID आवश्यक |
| **Android APK / iOS IPA** | PWA तैयार; `release-apk.yml` रियल Gradle प्रोजेक्ट जाँचता है | नकली WebView APK नहीं (बैकएंड को Node.js 22+ / Termux चाहिए); साइन्ड ऐप के लिए Capacitor + SDK + आपकी अपनी साइनिंग की आवश्यक |
| **Docker** | `Dockerfile` + `docker-compose.yml` | डिफ़ॉल्ट रूप से `127.0.0.1:3000` पर सीमित |

> **OCR भाषा डेटा**: `data/tessdata/*.traineddata.gz` में `eng` और `hin` पैक रखे जाते हैं (`@tesseract.js-data/*` से स्वचालित रूप से कॉपी या अनुपस्थित होने पर पहली बार उपयोग में Tesseract.js द्वारा डाउनलोड)। स्थिति देखने के लिए `node scripts/sentool-cli.mjs doctor` चलाएँ।

## सीमाएँ और ज़िम्मेदार उपयोग
- लॉगिन, CAPTCHA या एंटी-बॉट सुरक्षा को बायपास नहीं किया जाता।
- केवल वैध रिसर्च, डिफेंसिव सिक्योरिटी और पढ़ाई के लिए उपयोग करें।
- इंस्टॉलेशन, अपडेट, अनइंस्टॉल और समस्या समाधान के लिए [`INSTALLATION_HI.md`](./INSTALLATION_HI.md) तथा बिल्ड गाइड के लिए [`BUILD_GUIDE.md`](./BUILD_GUIDE.md) देखें।
