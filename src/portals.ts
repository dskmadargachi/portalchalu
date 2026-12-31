export const FUNCTIONS = ["login", "captcha", "otp", "submit", "payment"] as const;
export type PortalFunction = (typeof FUNCTIONS)[number];

export interface Portal {
  id: string;
  name: string;
  nameBn: string;
  url: string;
}

export const PORTALS: Portal[] = [
  { id: "svmcm", name: "SVMCM Scholarship", nameBn: "স্বামী বিবেকানন্দ স্কলারশিপ", url: "https://svmcm.wb.gov.in" },
  { id: "wbpms", name: "WBPMS Certificate", nameBn: "রেসিডেনশিয়াল / ইনকাম সার্টিফিকেট", url: "https://wbpms.in" },
  { id: "smartpds", name: "SmartPDS Ration", nameBn: "রেশন কার্ড", url: "https://wbpds.wb.gov.in" },
  { id: "banglarbhumi", name: "Banglarbhumi", nameBn: "বাংলারভূমি জমি", url: "https://banglarbhumi.gov.in" },
  { id: "kanyashree", name: "Kanyashree", nameBn: "কন্যাশ্রী", url: "https://www.wbkanyashree.gov.in" },
  { id: "aikyashree", name: "Aikyashree", nameBn: "ঐক্যশ্রী স্কলারশিপ", url: "https://www.wbmdfcscholarship.in" },
  { id: "edistrict", name: "e-District WB", nameBn: "ই-ডিস্ট্রিক্ট", url: "https://edistrict.wb.gov.in" },
  { id: "csc", name: "CSC Digital Seva", nameBn: "সিএসসি ডিজিটাল সেবা", url: "https://digitalseva.csc.gov.in" },
  { id: "uidai", name: "UIDAI Aadhaar", nameBn: "আধার", url: "https://myaadhaar.uidai.gov.in" },
  { id: "pan", name: "PAN (NSDL/UTI)", nameBn: "প্যান কার্ড", url: "https://www.onlineservices.nsdl.com" },
];

export function isPortalId(id: string): boolean {
  return PORTALS.some((p) => p.id === id);
}

export function isPortalFunction(fn: string): fn is PortalFunction {
  return (FUNCTIONS as readonly string[]).includes(fn);
}
