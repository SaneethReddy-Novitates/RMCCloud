import type { Language } from "@prisma/client";

export type NotificationEventType =
  | "ORDER_CHANGED"
  | "SITE_READY"
  | "SITE_HOLD"
  | "LOAD_BATCHED"
  | "LEFT_PLANT"
  | "ETA_SLIPPING"
  | "REACHED_SITE"
  | "POUR_STAGE"
  | "LOAD_AMBER"
  | "LOAD_RED"
  | "LOAD_AT_RISK"
  | "LOAD_EXPIRED"
  | "LOAD_DIVERTED"
  | "LOAD_REJECTED"
  | "EPOD_CAPTURED"
  | "BACK_AT_PLANT"
  | "STOCK_SHORTAGE"
  | "STOCK_VARIANCE"
  | "SITE_READY_ESCALATION"
  | "STAGE_SLA_ESCALATION_L1"
  | "STAGE_SLA_ESCALATION_L2";

export const CRITICAL_EVENTS: NotificationEventType[] = [
  "LOAD_AMBER",
  "LOAD_RED",
  "LOAD_AT_RISK",
  "LOAD_EXPIRED",
  "SITE_READY_ESCALATION",
  "STAGE_SLA_ESCALATION_L1",
  "STAGE_SLA_ESCALATION_L2",
];

interface TemplatePair {
  title: string;
  body: string;
}

const TEMPLATES: Record<Language, Record<string, TemplatePair>> = {
  EN: {
    SITE_READY: {
      title: "Site ready",
      body: "{site} is ready for {orderNo}. Batch load {n}.",
    },
    SITE_HOLD: {
      title: "Site on hold",
      body: "{site} is on hold: {reason}. Do not batch {orderNo}.",
    },
    LOAD_BATCHED: {
      title: "Load batched",
      body: "{loadNo}, {qty} m³ {grade} for {site}. Truck {truck}. Clock started {time}.",
    },
    LEFT_PLANT: {
      title: "Truck on the way",
      body: "Truck {truck} left the plant for {site}. ETA {eta}. Track: {link}",
    },
    REACHED_SITE: {
      title: "Truck at site",
      body: "Truck {truck} reached {site}. Age {age} min.",
    },
    LOAD_AMBER: {
      title: "Load at {age} min",
      body: "{loadNo} at {site} is {age} min old. Pour soon.",
    },
    LOAD_RED: {
      title: "URGENT: {age} min",
      body: "{loadNo} at {site} is {age} min old. Shelf life ends at {expiryTime}.",
    },
    LOAD_AT_RISK: {
      title: "Load at risk",
      body: "{loadNo} is predicted to miss its pour window. Divert, extend or reject now.",
    },
    LOAD_EXPIRED: {
      title: "EXPIRED: {loadNo}",
      body: "{loadNo} has reached its shelf life ({age} min). Record outcome immediately.",
    },
    LOAD_DIVERTED: {
      title: "Load diverted",
      body: "{loadNo} now goes to {newSite}. ETA {eta}.",
    },
    LOAD_REJECTED: {
      title: "Load rejected",
      body: "{loadNo}: {reason}. {qty} m³, estimated cost INR {cost}.",
    },
    STOCK_SHORTAGE: {
      title: "Stock shortage",
      body: "{material} at {plant}: need {required} {unit} for today and tomorrow, stock {stock} {unit}.",
    },
    STOCK_VARIANCE: {
      title: "Stock count variance",
      body: "{material} at {plant} has {variancePct}% variance ({varianceQty} {unit}).",
    },
    SITE_READY_ESCALATION: {
      title: "Site not ready",
      body: "{site} not confirmed ready; pour {orderNo} due at {pourTime}.",
    },
    ORDER_CHANGED: {
      title: "Order update",
      body: "Order {orderNo} for {site} ({qty} m³ {grade}) was {changeType}.",
    },
    ETA_SLIPPING: {
      title: "ETA slipping",
      body: "{loadNo} for {site} is delayed by {delayMin} min. New ETA {eta}.",
    },
    EPOD_CAPTURED: {
      title: "Delivery completed",
      body: "{loadNo} delivered {qty} m³ to {site}. Received by {receiver}.",
    },
    POUR_STAGE: {
      title: "{stageLabel}: {truck}",
      body: "Truck {truck} ({loadNo}) marked {stageLabel} at {site}. Age {age} min.",
    },
    BACK_AT_PLANT: {
      title: "Truck back at plant",
      body: "Truck {truck} ({loadNo}) returned to {plant} and is available.",
    },
    STAGE_SLA_ESCALATION_L1: {
      title: "L1 SLA Alert: {loadNo}",
      body: "{loadNo} ({truck}, {site}) exceeded {stageLabel} SLA ({elapsedMin} min vs {slaMin} min SLA). Plant & Field Officer action needed.",
    },
    STAGE_SLA_ESCALATION_L2: {
      title: "L2 MD Escalation: {loadNo}",
      body: "URGENT: {loadNo} ({truck}, {site}) is {overdueMin} min past {stageLabel} SLA ({elapsedMin} min elapsed vs {slaMin} min SLA). Escalated to MD.",
    },
  },
  TE: {
    SITE_READY: {
      title: "సైట్ సిద్ధంగా ఉంది",
      body: "{orderNo} కోసం {site} సిద్ధంగా ఉంది. లోడ్ {n} బ్యాచ్ చేయండి.",
    },
    SITE_HOLD: {
      title: "సైట్ హోల్డ్‌లో ఉంది",
      body: "{site} హోల్డ్‌లో ఉంది: {reason}. {orderNo} బ్యాచ్ చేయవద్దు.",
    },
    LOAD_BATCHED: {
      title: "లోడ్ బ్యాచ్ అయింది",
      body: "{loadNo}, {qty} m³ {grade} ({site}). ట్రక్ {truck}. సమయం {time}.",
    },
    LEFT_PLANT: {
      title: "ట్రక్ బయలుదేరింది",
      body: "ట్రక్ {truck} {site} కు బయలుదేరింది. ETA {eta}. ట్రాక్: {link}",
    },
    REACHED_SITE: {
      title: "ట్రక్ సైట్‌కు చేరింది",
      body: "ట్రక్ {truck} {site} కు చేరింది. వయస్సు {age} నిమి.",
    },
    LOAD_AMBER: {
      title: "లోడ్ {age} నిమి",
      body: "{site} వద్ద {loadNo} {age} నిమి అయింది. త్వరగా పోర్ చేయండి.",
    },
    LOAD_RED: {
      title: "అత్యవసరం: {age} నిమి",
      body: "{site} వద్ద {loadNo} {age} నిమి అయింది. గడువు {expiryTime}.",
    },
    LOAD_AT_RISK: {
      title: "లోడ్ ప్రమాదంలో ఉంది",
      body: "{loadNo} సమయానికి పోర్ కాకపోవచ్చు. డైవర్ట్, రిటార్డర్ లేదా రిజెక్ట్ చేయండి.",
    },
    LOAD_EXPIRED: {
      title: "గడువు ముగిసింది: {loadNo}",
      body: "{loadNo} షెల్ఫ్ లైఫ్ ముగిసింది ({age} నిమి). వెంటనే నిర్ణయం నమోదు చేయండి.",
    },
    LOAD_DIVERTED: {
      title: "లోడ్ డైవర్ట్ అయింది",
      body: "{loadNo} ఇప్పుడు {newSite} కు వెళ్తోంది. ETA {eta}.",
    },
    LOAD_REJECTED: {
      title: "లోడ్ తిరస్కరించబడింది",
      body: "{loadNo}: {reason}. {qty} m³, అంచనా ఖర్చు INR {cost}.",
    },
    STOCK_SHORTAGE: {
      title: "స్టాక్ కొరత",
      body: "{plant} లో {material}: అవసరం {required} {unit}, నిల్వ {stock} {unit}.",
    },
    SITE_READY_ESCALATION: {
      title: "సైట్ సిద్ధం కాలేదు",
      body: "{site} ఇంకా సిద్ధంగా లేదు; {orderNo} పోర్ సమయం {pourTime}.",
    },
    POUR_STAGE: {
      title: "{stageLabel}: {truck}",
      body: "ట్రక్ {truck} ({loadNo}) {site} వద్ద {stageLabel}. వయస్సు {age} నిమి.",
    },
    BACK_AT_PLANT: {
      title: "ట్రక్ ప్లాంట్‌కు తిరిగి వచ్చింది",
      body: "ట్రక్ {truck} ({loadNo}) {plant} కు తిరిగి వచ్చింది.",
    },
    STAGE_SLA_ESCALATION_L1: {
      title: "L1 SLA హెచ్చరిక: {loadNo}",
      body: "{loadNo} ({truck}, {site}) {stageLabel} SLA ({slaMin} నిమి) దాటింది ({elapsedMin} నిమి). ప్లాంట్ & ఫీల్డ్ ఆఫీసర్ చర్య అవసరం.",
    },
    STAGE_SLA_ESCALATION_L2: {
      title: "L2 MD ఎస్కలేషన్: {loadNo}",
      body: "అత్యవసరం: {loadNo} ({truck}, {site}) {stageLabel} SLA కంటే {overdueMin} నిమి ఆలస్యం ({elapsedMin} నిమి). MD కు ఎస్కలేట్ చేయబడింది.",
    },
  },
  HI: {
    SITE_READY: {
      title: "साइट तैयार है",
      body: "{orderNo} के लिए {site} तैयार है। लोड {n} बैच करें।",
    },
    SITE_HOLD: {
      title: "साइट होल्ड पर है",
      body: "{site} होल्ड पर है: {reason}। {orderNo} बैच न करें।",
    },
    LOAD_BATCHED: {
      title: "लोड बैच हुआ",
      body: "{loadNo}, {qty} m³ {grade} ({site})। ट्रक {truck}। समय {time}।",
    },
    LEFT_PLANT: {
      title: "ट्रक निकल गया",
      body: "ट्रक {truck} {site} के लिए निकला। ETA {eta}। ट्रैक: {link}",
    },
    REACHED_SITE: {
      title: "ट्रक साइट पर पहुंचा",
      body: "ट्रक {truck} {site} पर पहुंचा। आयु {age} मिनट।",
    },
    LOAD_AMBER: {
      title: "लोड {age} मिनट",
      body: "{site} पर {loadNo} {age} मिनट पुराना है। जल्दी पोर करें।",
    },
    LOAD_RED: {
      title: "अत्यावश्यक: {age} मिनट",
      body: "{site} पर {loadNo} {age} मिनट पुराना है। समाप्ति समय {expiryTime}।",
    },
    LOAD_AT_RISK: {
      title: "लोड जोखिम में",
      body: "{loadNo} समय से चूक सकता है। डायवर्ट, रिटार्डर या रिजेक्ट करें।",
    },
    LOAD_EXPIRED: {
      title: "समय समाप्त: {loadNo}",
      body: "{loadNo} की शेल्फ लाइफ समाप्त ({age} मिनट)। तुरंत निर्णय दर्ज करें।",
    },
    LOAD_DIVERTED: {
      title: "लोड डायवर्ट हुआ",
      body: "{loadNo} अब {newSite} जा रहा है। ETA {eta}।",
    },
    LOAD_REJECTED: {
      title: "लोड अस्वीकृत",
      body: "{loadNo}: {reason}। {qty} m³, अनुमानित लागत INR {cost}।",
    },
    STOCK_SHORTAGE: {
      title: "स्टॉक की कमी",
      body: "{plant} में {material}: आवश्यकता {required} {unit}, स्टॉक {stock} {unit}।",
    },
    SITE_READY_ESCALATION: {
      title: "साइट तैयार नहीं",
      body: "{site} की पुष्टि नहीं हुई; {orderNo} का पोर समय {pourTime}।",
    },
    POUR_STAGE: {
      title: "{stageLabel}: {truck}",
      body: "ट्रक {truck} ({loadNo}) ने {site} पर {stageLabel} दर्ज किया। आयु {age} मिनट।",
    },
    BACK_AT_PLANT: {
      title: "ट्रक प्लांट वापस पहुंचा",
      body: "ट्रक {truck} ({loadNo}) {plant} वापस पहुंच गया है।",
    },
    STAGE_SLA_ESCALATION_L1: {
      title: "L1 SLA अलर्ट: {loadNo}",
      body: "{loadNo} ({truck}, {site}) ने {stageLabel} SLA ({slaMin} मिनट) पार किया ({elapsedMin} मिनट)। प्लांट और फील्ड ऑफिसर की कार्रवाई आवश्यक।",
    },
    STAGE_SLA_ESCALATION_L2: {
      title: "L2 MD एस्केलेशन: {loadNo}",
      body: "अत्यावश्यक: {loadNo} ({truck}, {site}) {stageLabel} SLA से {overdueMin} मिनट देर है ({elapsedMin} मिनट)। MD को एस्केलेट किया गया।",
    },
  },
};

export function renderNotificationText(
  eventType: string,
  language: Language,
  vars: Record<string, string | number>
): TemplatePair {
  const tpl =
    TEMPLATES[language]?.[eventType] ??
    TEMPLATES.EN[eventType] ?? {
      title: eventType.replace(/_/g, " "),
      body: JSON.stringify(vars),
    };

  const replaceVars = (str: string) =>
    str.replace(/\{(\w+)\}/g, (_, key) =>
      vars[key] !== undefined ? String(vars[key]) : `{${key}}`
    );

  return {
    title: replaceVars(tpl.title),
    body: replaceVars(tpl.body),
  };
}

export const MOBILE_UI_LABELS: Record<Language, Record<string, string>> = {
  EN: {
    allSynced: "All synced",
    actionsWaiting: "actions waiting",
    leftPlant: "Left Plant",
    reachedSite: "Reached Site",
    pourStarted: "Pour Started",
    pourEnded: "Pour Ended",
    backAtPlant: "Back at Plant",
    captureEpod: "Capture e-POD",
    siteReady: "Confirm Site Ready",
    reportHold: "Report Hold",
    navigate: "Navigate",
    noTrip: "No trip assigned",
    concreteAge: "Concrete Age",
    remaining: "left",
  },
  TE: {
    allSynced: "అన్నీ సింక్ అయ్యాయి",
    actionsWaiting: "చర్యలు వేచి ఉన్నాయి",
    leftPlant: "ప్లాంట్ నుండి బయలుదేరింది",
    reachedSite: "సైట్‌కు చేరింది",
    pourStarted: "పోర్ ప్రారంభం",
    pourEnded: "పోర్ ముగిసింది",
    backAtPlant: "ప్లాంట్‌కు తిరిగి వచ్చింది",
    captureEpod: "e-POD నమోదు",
    siteReady: "సైట్ సిద్ధం నిర్ధారించు",
    reportHold: "హోల్డ్ నివేదించు",
    navigate: "నావిగేట్",
    noTrip: "ట్రిప్ కేటాయించబడలేదు",
    concreteAge: "కాంక్రీట్ వయస్సు",
    remaining: "మిగిలింది",
  },
  HI: {
    allSynced: "सब सिंक है",
    actionsWaiting: "कार्रवाई लंबित",
    leftPlant: "प्लांट से निकला",
    reachedSite: "साइट पर पहुंचा",
    pourStarted: "पोर शुरू",
    pourEnded: "पोर समाप्त",
    backAtPlant: "प्लांट वापस",
    captureEpod: "e-POD दर्ज करें",
    siteReady: "साइट तैयार पुष्टि",
    reportHold: "होल्ड रिपोर्ट करें",
    navigate: "नेविगेट",
    noTrip: "कोई ट्रिप नहीं",
    concreteAge: "कंक्रीट आयु",
    remaining: "शेष",
  },
};
