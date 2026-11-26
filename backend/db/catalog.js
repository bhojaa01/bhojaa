// `names` holds draft translations; admins can change them under Categories.
module.exports = [
  {
    name: "Rice & Meals",
    slug: "rice-meals",
    names: { hi: "चावल और भोजन", kn: "ಅನ್ನ ಮತ್ತು ಊಟ", ta: "சாதம் & உணவு", te: "అన్నం & భోజనం", ml: "ചോറും ഊണും" },
    diet: "all",
    image: "https://images.unsplash.com/photo-1512058564366-18510be2db19?auto=format&fit=crop&w=1200&q=80",
    foods: ["Veg thali", "Veg biryani", "Jeera rice", "Lemon rice", "Curd rice", "Pulao", "Fried rice", "Khichdi", "Sambar rice"]
  },
  {
    name: "Curries & Gravies",
    slug: "curries-gravies",
    names: { hi: "करी और ग्रेवी", kn: "ಸಾರು ಮತ್ತು ಗ್ರೇವಿ", ta: "குழம்பு & கிரேவி", te: "కూరలు & గ్రేవీలు", ml: "കറികളും ഗ്രേവികളും" },
    diet: "all",
    image: "https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=1200&q=80",
    foods: ["Dal", "Sambar", "Mixed veg curry", "Paneer curry", "Chicken curry", "Egg curry", "Fish curry", "Rajma"]
  },
  {
    name: "Roti & Chapati",
    slug: "roti-chapati",
    names: { hi: "रोटी और चपाती", kn: "ರೊಟ್ಟಿ ಮತ್ತು ಚಪಾತಿ", ta: "ரொட்டி & சப்பாத்தி", te: "రొట్టె & చపాతీ", ml: "റൊട്ടിയും ചപ്പാത്തിയും" },
    diet: "veg",
    image: "https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=1200&q=80",
    foods: ["Chapati", "Roti", "Paratha", "Naan", "Poori", "Thepla"]
  },
  {
    name: "Breakfast",
    slug: "breakfast",
    names: { hi: "नाश्ता", kn: "ಬೆಳಗಿನ ತಿಂಡಿ", ta: "காலை உணவு", te: "అల్పాహారం", ml: "പ്രാതൽ" },
    diet: "all",
    image: "https://images.unsplash.com/photo-1533089860892-a7c6f0a88666?auto=format&fit=crop&w=1200&q=80",
    foods: ["Idli", "Dosa", "Poha", "Upma", "Pancakes", "Bread", "Uttapam", "Pongal"]
  },
  {
    name: "Homemade Food",
    slug: "homemade",
    names: { hi: "घर का खाना", kn: "ಮನೆ ಊಟ", ta: "வீட்டு சமையல்", te: "ఇంటి భోజనం", ml: "വീട്ടിലെ ഭക്ഷണം" },
    diet: "all",
    image: "https://images.unsplash.com/photo-1476224203421-9ac39bcb3327?auto=format&fit=crop&w=1200&q=80",
    foods: ["Home cooked meal", "Leftover lunch", "Leftover dinner", "Family meal"]
  },
  {
    name: "Packed Food",
    slug: "packed",
    names: { hi: "पैक किया हुआ खाना", kn: "ಪ್ಯಾಕ್ ಮಾಡಿದ ಆಹಾರ", ta: "பேக் செய்த உணவு", te: "ప్యాక్ చేసిన ఆహారం", ml: "പാക്ക് ചെയ്ത ഭക്ഷണം" },
    diet: "all",
    image: "https://images.unsplash.com/photo-1604908176997-125f25cc6f3d?auto=format&fit=crop&w=1200&q=80",
    foods: ["Packed lunch", "Tiffin box", "Packed snacks", "Meal box"]
  },
  {
    name: "Snacks",
    slug: "snacks",
    names: { hi: "स्नैक्स", kn: "ಕುರುಕಲು ತಿಂಡಿ", ta: "சிற்றுண்டி", te: "స్నాక్స్", ml: "ലഘുഭക്ഷണം" },
    diet: "all",
    image: "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=1200&q=80",
    foods: ["Samosa", "Pakora", "Mixture", "Sandwich", "Vada", "Bonda"]
  },
  {
    name: "Sweets & Desserts",
    slug: "sweets-desserts",
    names: { hi: "मिठाई और डेज़र्ट", kn: "ಸಿಹಿ ತಿಂಡಿಗಳು", ta: "இனிப்புகள்", te: "స్వీట్లు & డెజర్ట్‌లు", ml: "മധുരപലഹാരങ്ങൾ" },
    diet: "veg",
    image: "https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=1200&q=80",
    foods: ["Gulab jamun", "Payasam", "Cake", "Halwa", "Laddu", "Kheer"]
  },
  {
    name: "Fruits",
    slug: "fruits",
    names: { hi: "फल", kn: "ಹಣ್ಣುಗಳು", ta: "பழங்கள்", te: "పండ్లు", ml: "പഴങ്ങൾ" },
    diet: "veg",
    image: "https://images.unsplash.com/photo-1610832958506-aa56368176cf?auto=format&fit=crop&w=1200&q=80",
    foods: ["Banana", "Apple", "Mixed fruit", "Orange", "Grapes", "Papaya"]
  },
  {
    name: "Vegetables & Salads",
    slug: "vegetables-salads",
    names: { hi: "सब्ज़ियाँ और सलाद", kn: "ತರಕಾರಿ ಮತ್ತು ಸಲಾಡ್", ta: "காய்கறிகள் & சாலட்", te: "కూరగాయలు & సలాడ్‌లు", ml: "പച്ചക്കറികളും സാലഡും" },
    diet: "veg",
    image: "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=1200&q=80",
    foods: ["Mixed salad", "Cut vegetables", "Raita", "Kosambari"]
  },
  {
    name: "Dairy Products",
    slug: "dairy",
    names: { hi: "डेयरी उत्पाद", kn: "ಹಾಲಿನ ಉತ್ಪನ್ನಗಳು", ta: "பால் பொருட்கள்", te: "పాల ఉత్పత్తులు", ml: "പാലുൽപ്പന്നങ്ങൾ" },
    diet: "veg",
    image: "https://images.unsplash.com/photo-1628088062854-d1870b4553da?auto=format&fit=crop&w=1200&q=80",
    foods: ["Milk", "Curd", "Paneer", "Buttermilk", "Ghee"]
  },
  {
    name: "Beverages",
    slug: "beverages",
    names: { hi: "पेय पदार्थ", kn: "ಪಾನೀಯಗಳು", ta: "பானங்கள்", te: "పానీయాలు", ml: "പാനീയങ്ങൾ" },
    diet: "all",
    image: "https://images.unsplash.com/photo-1544145945-f904853959e0?auto=format&fit=crop&w=1200&q=80",
    foods: ["Tea", "Coffee", "Juice", "Buttermilk", "Lassi"]
  },
  {
    name: "Party / Event Leftovers",
    slug: "party-leftovers",
    names: { hi: "पार्टी / समारोह का बचा खाना", kn: "ಪಾರ್ಟಿ / ಸಮಾರಂಭದ ಉಳಿದ ಆಹಾರ", ta: "விழா / நிகழ்ச்சி மீதி உணவு", te: "పార్టీ / వేడుకలో మిగిలిన ఆహారం", ml: "പാർട്ടി / ചടങ്ങിലെ ബാക്കി ഭക്ഷണം" },
    diet: "all",
    image: "https://images.unsplash.com/photo-1414235077428-338989a2e8c0?auto=format&fit=crop&w=1200&q=80",
    foods: ["Party leftovers", "Wedding leftovers", "Event catering leftover", "Bulk cooked food"]
  },
  {
    name: "Other Food",
    slug: "other",
    names: { hi: "अन्य खाना", kn: "ಇತರ ಆಹಾರ", ta: "மற்ற உணவு", te: "ఇతర ఆహారం", ml: "മറ്റ് ഭക്ഷണം" },
    diet: "all",
    image: "https://images.unsplash.com/photo-1504674900247-0877df9cc836?auto=format&fit=crop&w=1200&q=80",
    foods: ["Other leftover food"]
  }
];
