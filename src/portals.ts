export const FUNCTIONS = [
  "login", "captcha", "otp", "submit", "upload", "payment", "download", "search",
] as const;
export type PortalFunction = (typeof FUNCTIONS)[number];

export const CATEGORIES = [
  "scholarship", "certificate", "welfare", "land", "jobs",
  "identity", "transport", "business", "health", "utility",
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Portal {
  id: string;
  name: string;
  nameBn: string;
  /** Official portal URL, checked against public official directories. */
  url: string;
  category: Category;
  /** Only the functions this portal actually has. E.g. a free scholarship
   *  has no payment step, so no payment report buttons are shown for it. */
  functions: PortalFunction[];
}

const F = (...fns: PortalFunction[]) => fns;
// Common shapes
const APPLY = F("login", "captcha", "otp", "submit", "upload", "download");
const APPLY_PAY = F("login", "captcha", "otp", "submit", "upload", "payment", "download");
const STATUS = F("login", "otp", "search", "download");

export const PORTALS: Portal[] = [
  // --- Scholarship / education (WB + central) ---
  { id: "svmcm", name: "SVMCM Scholarship", nameBn: "স্বামী বিবেকানন্দ স্কলারশিপ", url: "https://svmcm.wb.gov.in", category: "scholarship", functions: APPLY },
  { id: "aikyashree", name: "Aikyashree (WBMDFC)", nameBn: "ঐক্যশ্রী স্কলারশিপ", url: "https://wbmdfcscholarship.in", category: "scholarship", functions: APPLY },
  { id: "oasis", name: "OASIS Scholarship", nameBn: "ওয়েসিস SC/ST/OBC স্কলারশিপ", url: "https://oasis.gov.in", category: "scholarship", functions: F("login", "captcha", "submit", "upload", "download") },
  { id: "kanyashree", name: "Kanyashree", nameBn: "কন্যাশ্রী", url: "https://www.wbkanyashree.gov.in", category: "scholarship", functions: F("login", "captcha", "submit", "upload", "download", "search") },
  { id: "nsp", name: "National Scholarship (NSP)", nameBn: "জাতীয় স্কলারশিপ পোর্টাল", url: "https://scholarships.gov.in", category: "scholarship", functions: APPLY },
  { id: "wbscc", name: "WB Student Credit Card", nameBn: "স্টুডেন্ট ক্রেডিট কার্ড", url: "https://wbscc.wb.gov.in", category: "scholarship", functions: APPLY },
  { id: "wbcap", name: "WBCAP College Admission", nameBn: "কলেজে ভর্তি (কেন্দ্রীয়)", url: "https://wbcap.in", category: "scholarship", functions: APPLY },

  // --- Certificates (WB) ---
  { id: "wbpms", name: "WBPMS Certificate", nameBn: "রেসিডেনশিয়াল / ইনকাম সার্টিফিকেট", url: "https://wbpms.in/citizen", category: "certificate", functions: APPLY },
  { id: "edistrict", name: "e-District WB", nameBn: "ই-ডিস্ট্রিক্ট সার্টিফিকেট", url: "https://edistrict.wb.gov.in", category: "certificate", functions: APPLY_PAY },
  { id: "caste", name: "WB Caste Certificate", nameBn: "জাতিগত সার্টিফিকেট SC/ST/OBC", url: "https://castcertificatewb.gov.in", category: "certificate", functions: F("login", "captcha", "otp", "submit", "upload", "download", "search") },
  { id: "birthdeath", name: "Janma-Mrityu Tathya", nameBn: "জন্ম / মৃত্যু সার্টিফিকেট", url: "https://janma-mrityutathya.wb.gov.in", category: "certificate", functions: APPLY_PAY },

  // --- Welfare / schemes ---
  { id: "smartpds", name: "SmartPDS Ration", nameBn: "রেশন কার্ড", url: "https://wb.smartpds.nic.in/login", category: "welfare", functions: F("login", "captcha", "otp", "submit", "upload", "download", "search") },
  { id: "lakshmir", name: "Lakshmir Bhandar", nameBn: "লক্ষ্মীর ভাণ্ডার", url: "https://socialsecurity.wb.gov.in", category: "welfare", functions: STATUS },
  { id: "swasthyasathi", name: "Swasthya Sathi", nameBn: "স্বাস্থ্য সাথী কার্ড", url: "https://swasthyasathi.gov.in", category: "health", functions: STATUS },
  { id: "krishakbandhu", name: "Krishak Bandhu", nameBn: "কৃষক বন্ধু", url: "https://krishakbandhu.net", category: "welfare", functions: F("login", "otp", "submit", "upload", "search") },
  { id: "rupashree", name: "Rupashree", nameBn: "রূপশ্রী", url: "https://wbrupashree.gov.in", category: "welfare", functions: F("login", "captcha", "submit", "upload", "search") },
  { id: "pmkisan", name: "PM-KISAN", nameBn: "পিএম কিষাণ", url: "https://pmkisan.gov.in", category: "welfare", functions: F("login", "captcha", "otp", "submit", "search", "download") },
  { id: "wbfr", name: "WB Farmer Registry (AgriStack)", nameBn: "কৃষক রেজিস্ট্রি (Farmer ID)", url: "https://wbfr.agristack.gov.in/farmer-registry-wb/#/", category: "welfare", functions: F("login", "captcha", "otp", "submit", "search", "download") },
  { id: "eshram", name: "e-Shram", nameBn: "ই-শ্রম কার্ড", url: "https://eshram.gov.in", category: "welfare", functions: F("login", "captcha", "otp", "submit", "download") },
  { id: "pmfby", name: "PMFBY Fasal Bima", nameBn: "ফসল বিমা", url: "https://pmfby.gov.in", category: "welfare", functions: APPLY_PAY },
  { id: "jeevanpramaan", name: "Jeevan Pramaan", nameBn: "জীবন প্রমাণ (লাইফ সার্টিফিকেট)", url: "https://jeevanpramaan.gov.in", category: "welfare", functions: F("login", "otp", "submit", "download") },
  { id: "pfms", name: "PFMS Payment Track", nameBn: "পিএফএমএস পেমেন্ট ট্র্যাক", url: "https://pfms.nic.in", category: "welfare", functions: F("login", "captcha", "search", "download") },

  // --- Land / tax / utility (WB) ---
  { id: "banglarbhumi", name: "Banglarbhumi", nameBn: "বাংলারভূমি জমি", url: "https://banglarbhumi.gov.in", category: "land", functions: F("login", "captcha", "otp", "submit", "payment", "download", "search") },
  { id: "prdtax", name: "WB Property Tax", nameBn: "সম্পত্তি কর (পঞ্চায়েত)", url: "https://prdtax.wb.gov.in", category: "utility", functions: F("login", "captcha", "otp", "submit", "payment", "download") },
  { id: "wbsedcl", name: "WBSEDCL Electricity", nameBn: "বিদ্যুৎ বিল", url: "https://portal.wbsedcl.in", category: "utility", functions: F("login", "captcha", "otp", "payment", "download", "search") },

  // --- Jobs ---
  { id: "employmentbank", name: "Employment Bank WB", nameBn: "এমপ্লয়মেন্ট ব্যাংক", url: "https://employmentbankwb.gov.in", category: "jobs", functions: F("login", "captcha", "submit", "upload", "download", "search") },
  { id: "wbpsc", name: "WBPSC", nameBn: "পিএসসি চাকরির পরীক্ষা", url: "https://psc.wb.gov.in", category: "jobs", functions: APPLY_PAY },

  // --- Identity / documents ---
  { id: "uidai", name: "UIDAI Aadhaar", nameBn: "আধার", url: "https://myaadhaar.uidai.gov.in", category: "identity", functions: APPLY_PAY },
  { id: "pan", name: "PAN (Protean/NSDL)", nameBn: "প্যান কার্ড", url: "https://onlineservices.proteantech.in", category: "identity", functions: APPLY_PAY },
  { id: "voter", name: "Voter Service (ECI)", nameBn: "ভোটার কার্ড", url: "https://voters.eci.gov.in", category: "identity", functions: F("login", "captcha", "otp", "submit", "upload", "download", "search") },
  { id: "digilocker", name: "DigiLocker", nameBn: "ডিজিলকার", url: "https://www.digilocker.gov.in", category: "identity", functions: F("login", "captcha", "otp", "upload", "download", "search") },
  { id: "passport", name: "Passport Seva", nameBn: "পাসপোর্ট", url: "https://www.passportindia.gov.in", category: "identity", functions: F("login", "captcha", "submit", "upload", "payment", "download") },

  // --- Transport / tickets ---
  { id: "sarathi", name: "Sarathi Driving Licence", nameBn: "ড্রাইভিং লাইসেন্স", url: "https://sarathi.parivahan.gov.in", category: "transport", functions: APPLY_PAY },
  { id: "vahan", name: "Vahan Vehicle / RC", nameBn: "গাড়ির RC / ট্যাক্স", url: "https://vahan.parivahan.gov.in", category: "transport", functions: F("login", "captcha", "otp", "submit", "payment", "download", "search") },
  { id: "irctc", name: "IRCTC Train Ticket", nameBn: "ট্রেনের টিকিট", url: "https://www.irctc.co.in", category: "transport", functions: F("login", "captcha", "otp", "submit", "payment", "download", "search") },

  // --- Business / tax / operator ---
  { id: "csc", name: "CSC Digital Seva", nameBn: "সিএসসি ডিজিটাল সেবা", url: "https://digitalseva.csc.gov.in", category: "business", functions: F("login", "captcha", "otp", "submit", "payment", "download") },
  { id: "udyam", name: "Udyam Registration", nameBn: "উদ্যম রেজিস্ট্রেশন", url: "https://udyamregistration.gov.in", category: "business", functions: F("login", "captcha", "otp", "submit", "download") },
  { id: "tradelicence", name: "Shilpa Sathi Trade Licence", nameBn: "ট্রেড লাইসেন্স", url: "https://silpasathi.wb.gov.in", category: "business", functions: APPLY_PAY },
  { id: "gst", name: "GST Portal", nameBn: "জিএসটি", url: "https://www.gst.gov.in", category: "business", functions: APPLY_PAY },
  { id: "incometax", name: "Income Tax e-Filing", nameBn: "আয়কর রিটার্ন", url: "https://www.incometax.gov.in", category: "business", functions: APPLY_PAY },
  { id: "epfo", name: "EPFO / PF", nameBn: "পিএফ / UAN", url: "https://unifiedportal-mem.epfindia.gov.in", category: "business", functions: F("login", "captcha", "otp", "submit", "upload", "download") },

  // --- Health ---
  { id: "ayushman", name: "Ayushman Bharat PM-JAY", nameBn: "আয়ুষ্মান কার্ড", url: "https://beneficiary.nha.gov.in", category: "health", functions: F("login", "captcha", "otp", "submit", "download", "search") },
  { id: "abha", name: "ABHA Health ID", nameBn: "আভা হেলথ আইডি", url: "https://abha.abdm.gov.in", category: "health", functions: F("login", "captcha", "otp", "submit", "download") },
];

/**
 * The portal's real logo: its own favicon, served from the portal's
 * official domain (same origin as its official URL — never a third-party
 * icon service). If it fails to load (portal down, no favicon), the UI
 * falls back to initials. A few portals keep their icon at a known
 * non-standard path on the same official domain.
 */
const LOGO_PATH: Record<string, string> = {};

export function portalLogo(portal: Portal): string {
  const origin = new URL(portal.url).origin;
  return origin + (LOGO_PATH[portal.id] ?? "/favicon.ico");
}

export function getPortal(id: string): Portal | undefined {
  return PORTALS.find((p) => p.id === id);
}

export function isPortalId(id: string): boolean {
  return PORTALS.some((p) => p.id === id);
}

export function isPortalFunction(fn: string): fn is PortalFunction {
  return (FUNCTIONS as readonly string[]).includes(fn);
}

/** True only if that function actually exists on that portal. */
export function isFunctionForPortal(portalId: string, fn: string): boolean {
  const portal = getPortal(portalId);
  return !!portal && (portal.functions as string[]).includes(fn);
}
