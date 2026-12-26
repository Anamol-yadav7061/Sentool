# SENTOOL इंस्टॉलेशन गाइड (हिन्दी)

[Read in English (`INSTALLATION_EN.md`)](./INSTALLATION_EN.md)

## आवश्यक सॉफ्टवेयर
- **Node.js 22+** (बिल्ट-इन `node:sqlite` के लिए ज़रूरी)
- **npm** या **bun**
- वैकल्पिक लोकल टूल्स: `tesseract-ocr` (`eng` व `hin` भाषा पैक), `ffmpeg` / `ffprobe`, `tshark`

## 1. कंप्यूटर पर चलाना (Linux / macOS / Windows)
```bash
git clone <your-sentool-repo-url>
cd sentool
npm install
npm run build
HOST=127.0.0.1 PORT=3000 npm run start
```
ब्राउज़र में `http://127.0.0.1:3000` खोलें। डिफ़ॉल्ट रूप से SENTOOL केवल localhost पर चलता है।

## 2. ऐप के रूप में इंस्टॉल करें (PWA)
- **डेस्कटॉप (Chrome / Edge / Brave)**: ऊपर हेडर में **Install** बटन पर क्लिक करें।
- **Android (Chrome)**: ब्राउज़र मेनू से **Install app** या **Add to Home screen** चुनें।
- **iPhone/iPad (Safari)**: **Share** दबाएँ → **Add to Home Screen** चुनें।

## 3. Android Termux (बिना Root के)
```bash
pkg install -y git
git clone <your-sentool-repo-url>
cd sentool
bash scripts/install-termux.sh
HOST=127.0.0.1 PORT=3000 npm run start
```
> **ईमानदार जानकारी**: Android `.apk`, Windows `.exe`, macOS `.dmg` और iOS `.ipa` फ़ाइलों को बनाने के लिए अलग-अलग नेटिव SDK और साइनिंग कीज़ की आवश्यकता होती है। इस Linux वातावरण में नकली या प्लेसहोल्डर बाइनरी नहीं बनाई गई हैं।
