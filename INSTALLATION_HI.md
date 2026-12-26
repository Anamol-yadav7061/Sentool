# SENTOOL इंस्टॉलेशन गाइड (हिन्दी)

[Read in English (`INSTALLATION_EN.md`)](./INSTALLATION_EN.md) · [मुख्य `README.md` पर लौटें](./README.md)

## आवश्यकताएँ
- **Node.js 22+** (बिल्ट-इन `node:sqlite` के लिए ज़रूरी)
- **npm** या **bun**
- वैकल्पिक लोकल टूल्स: `ffmpeg`, `tesseract`, `exiftool`, `tshark`

## 1. Linux / Kali Linux (बिना Root के इंस्टॉल)
```bash
git clone <your-sentool-repo-url>
cd sentool
bash scripts/install-linux.sh
sentool doctor
sentool start
```

### Debian / Ubuntu / Kali `.deb` पैकेज
```bash
bash scripts/build-deb.sh
sudo apt install ./release/sentool_1.0.0_$(dpkg --print-architecture).deb
sentool start
```

## 2. Android Termux (ARM64, बिना Root के)
```bash
pkg install -y git
git clone <your-sentool-repo-url>
cd sentool
bash scripts/install-termux.sh
SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start
```
ब्राउज़र में `http://127.0.0.1:3000` खोलें और **Install** दबाकर PWA जोड़ें।

## 3. Kali NetHunter (ARM64)
```bash
git clone <your-sentool-repo-url>
cd sentool
bash scripts/install-nethunter.sh
SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start
```

## 4. Windows 10 / 11
- **पोर्टेबल ZIP से**: ZIP एक्सट्रैक्ट करें और `start-sentool.bat` चलाएँ (Node.js 22+ आवश्यक)।
- **सोर्स से**:
```powershell
git clone <your-sentool-repo-url>
cd sentool
npm install
npm run build
$env:SENTOOL_HOST="127.0.0.1"; $env:PORT="3000"; npm run start
```

## 5. macOS (Intel और Apple Silicon)
- **पोर्टेबल टारबॉल से**: एक्सट्रैक्ट करके `./start-sentool.command` चलाएँ।
- **सोर्स से**:
```bash
git clone <your-sentool-repo-url>
cd sentool
npm install && npm run build
SENTOOL_HOST=127.0.0.1 PORT=3000 npm run start
```

## 6. Web, PWA और iPhone / iPad
- **Chrome / Edge / Brave**: ऊपर हेडर में **Install** बटन पर क्लिक करें।
- **iOS Safari**: **Share** दबाएँ → **Add to Home Screen** चुनें।

## 7. Docker
```bash
docker compose up --build -d
```
यह केवल `http://127.0.0.1:3000` पर खुलता है।

## 8. CLI उपयोग, अपडेट और अनइंस्टॉल
```bash
node scripts/sentool-cli.mjs version
node scripts/sentool-cli.mjs doctor
node scripts/sentool-cli.mjs health
node scripts/sentool-cli.mjs hash path/to/file
node scripts/sentool-cli.mjs start
```
- **अपडेट**: `bash scripts/install-termux.sh --update`, `bash scripts/install-nethunter.sh --update` या `git pull && npm install && npm run build`।
- **अनइंस्टॉल**: `bash scripts/uninstall.sh` (लोकल डेटा सुरक्षित रहता है; पूरा डेटा हटाने के लिए `--purge-data` जोड़ें)।

## 9. समस्या समाधान (Troubleshooting)
- **`node:sqlite` त्रुटि**: Node.js 22 या नया संस्करण इंस्टॉल करें।
- **Port 3000 व्यस्त है**: शुरू करने से पहले `PORT=3001` सेट करें।
- **साइन्ड APK / EXE / MSI / DMG / IPA**: प्लेटफॉर्म SDK और साइनिंग आवश्यकताओं के लिए [`BUILD_GUIDE.md`](./BUILD_GUIDE.md) देखें।
