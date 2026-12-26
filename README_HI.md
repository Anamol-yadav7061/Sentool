# SENTOOL — यूनिवर्सल इंटेलिजेंस और सिक्योरिटी टूलकिट (हिन्दी)

**टैगलाइन:** One Platform. Unlimited Intelligence.  
[Read in English (`README_EN.md`)](./README_EN.md) · [मुख्य `README.md` पर लौटें](./README.md)

## SENTOOL क्या है?

SENTOOL एक एकीकृत प्लेटफॉर्म है जो पब्लिक OSINT रिसर्च, इमेज OCR और मेटाडेटा विश्लेषण, मीडिया इंस्पेक्शन, नेटवर्क डायग्नोस्टिक्स, PCAP विश्लेषण, डिजिटल फॉरेंसिक्स और डेवलपर टूल्स को एक ही जगह पर लाता है।

### मुख्य मॉड्यूल
- **OSINT Recon (बिना API Key के)**:
  - **Domain Intel**: DNS रिकॉर्ड, SPF/DMARC/DKIM सेलेक्टर, TLS सर्टिफिकेट, `crt.sh` सबडोमेन, `abuse.ch URLhaus` जाँच और ThreatFox / AlienVault OTX / CISA KEV के आधिकारिक लिंक।
  - **IP & ASN Intel**: रिवर्स DNS, RDAP जानकारी, `Shodan InternetDB` पैसिव पोर्ट्स/CVE और `RIPEstat` BGP नेटवर्क जानकारी।
  - **Username & Profiles**: पब्लिक हैंडल जाँच और `WhatsMyName`, `Sherlock`, `Maigret`, GitHub के सीधे लिंक। (ध्यान दें: HTTP 200 मिलना किसी एक ही व्यक्ति के खाते का प्रमाण नहीं है।)
  - **Email & Org**: ईमेल सिंटैक्स, MX/SPF/DMARC/DKIM सेलेक्टर, संगठन जानकारी और `Have I Been Pwned` / `h8mail` के आधिकारिक लिंक।
  - **Social Public**: GitHub और Reddit के लिए पब्लिक JSON जाँच तथा YouTube, X, Instagram, Facebook, LinkedIn, TikTok और Telegram के लिए सीधे आधिकारिक ब्राउज़र लिंक (कोई लॉगिन या एंटी-बॉट बायपास नहीं)।
- **Visual Intelligence**: ड्रैग-एंड-ड्रॉप, अपलोड और क्लिपबोर्ड पेस्ट (`Ctrl+V`)। लोकल इंग्लिश/हिन्दी Tesseract OCR, QR/बारकोड स्कैन, EXIF विश्लेषण और रिवर्स इमेज सर्च लिंक (Google Lens, Bing, TinEye, Yandex, Wikimedia Commons, Openverse)।
- **Network & PCAP**: नेटवर्क इंटरफेस, DNS, HTTP/TLS जाँच और ऑफलाइन PCAP/PCAPNG पैकेट विश्लेषण।
- **Digital Forensics**: फाइल सिग्नेचर, SHA-256/SHA-512 हैश, डुप्लीकेट पहचान, लॉग/JSON/CSV विश्लेषण और रीड-ओनली एविडेंस वॉल्ट।
- **Tool Explorer + Open-Source Ecosystem**: बिल्ट-इन मॉड्यूल और 10 प्रसिद्ध ओपन-सोर्स टूल्स (Sherlock, Maigret, SpiderFoot, Recon-ng, theHarvester, h8mail, ExifTool, Tesseract, FFmpeg, Wireshark/tshark) की संदर्भ जानकारी।
- **इंस्टॉल करने योग्य PWA**: मोबाइल और डेस्कटॉप ब्राउज़र में ऐप की तरह इंस्टॉल करें।

## ज़िम्मेदार उपयोग

SENTOOL का उपयोग केवल वैध रिसर्च, डिफेंसिव सिक्योरिटी, डिजिटल फॉरेंसिक्स और पढ़ाई के लिए करें। किसी भी वेबसाइट के लॉगिन, CAPTCHA या निजी डेटा को बायपास करने का प्रयास न करें।
