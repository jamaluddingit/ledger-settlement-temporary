export type OfficialSourceGroup = "ministry" | "bangladesh_bank" | "bjmc";
export type OfficialFilterKey = string;

export interface OfficialFeedSource {
  id: string;
  group: OfficialSourceGroup;
  filterKey: OfficialFilterKey;
  ministryKey: string;
  authority: string;
  pageUrl: string;
  defaultCategory: string;
  language: "bn" | "en" | "mixed";
}

export interface OfficialInstitutionDef {
  key: OfficialFilterKey;
  label: string;
  domains: string[];
  group: OfficialSourceGroup;
  feeds: Array<{
    id: string;
    pageUrl: string;
    defaultCategory: string;
    language: "bn" | "en" | "mixed";
  }>;
}

export interface OfficialMinistryDef {
  key: string;
  label: string;
  institutions: OfficialInstitutionDef[];
}

export const OFFICIAL_MINISTRIES: OfficialMinistryDef[] = [
  {
    key: "fid",
    label: "অর্থ মন্ত্রণালয় (আর্থিক প্রতিষ্ঠান বিভাগ)",
    institutions: [
      {
        key: "bangladesh_bank",
        label: "বাংলাদেশ ব্যাংক",
        domains: ["bb.org.bd"],
        group: "bangladesh_bank",
        feeds: [
          {
            id: "bb_circular_bn",
            pageUrl: "https://www.bb.org.bd/bn/index.php/mediaroom/circular",
            defaultCategory: "সার্কুলার",
            language: "bn"
          },
          {
            id: "bb_circular_en",
            pageUrl: "https://www.bb.org.bd/en/index.php/mediaroom/circular",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          },
          {
            id: "bb_guideline_bn",
            pageUrl: "https://www.bb.org.bd/bn/index.php/aboutus/regulationguideline",
            defaultCategory: "নীতিমালা",
            language: "bn"
          },
          {
            id: "bb_guideline_en",
            pageUrl: "https://www.bb.org.bd/en/index.php/aboutus/regulationguideline",
            defaultCategory: "নীতিমালা",
            language: "mixed"
          },
          {
            id: "bb_notice_bn",
            pageUrl: "https://www.bb.org.bd/bn/index.php/mediaroom/notice",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          },
          {
            id: "bb_notice_en",
            pageUrl: "https://www.bb.org.bd/en/index.php/mediaroom/notice",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          },
          {
            id: "bb_pressrelease_bn",
            pageUrl: "https://www.bb.org.bd/bn/index.php/mediaroom/pressrelease",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          },
          {
            id: "bb_pressrelease_en",
            pageUrl: "https://www.bb.org.bd/en/index.php/mediaroom/pressrelease",
            defaultCategory: "প্রজ্ঞাপন",
            language: "mixed"
          },
          {
            id: "bb_monetarypolicy_bn",
            pageUrl: "https://www.bb.org.bd/bn/index.php/monetarypolicy",
            defaultCategory: "নীতিমালা",
            language: "bn"
          },
          {
            id: "bb_monetarypolicy_en",
            pageUrl: "https://www.bb.org.bd/en/index.php/monetarypolicy",
            defaultCategory: "নীতিমালা",
            language: "mixed"
          }
        ]
      },
      {
        key: "fid_hq",
        label: "আর্থিক প্রতিষ্ঠান বিভাগ (মন্ত্রণালয়)",
        domains: ["fid.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "fid_notices",
            pageUrl: "https://fid.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          },
          {
            id: "fid_circular",
            pageUrl: "https://fid.gov.bd/site/view/circular",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "bsec",
        label: "বাংলাদেশ সিকিউরিটিজ অ্যান্ড এক্সচেঞ্জ কমিশন (বিএসইসি)",
        domains: ["sec.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bsec_notices",
            pageUrl: "https://sec.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          }
        ]
      },
      {
        key: "mra",
        label: "মাইক্রোক্রেডিট রেগুলেটরী অথরিটি (এমআরএ)",
        domains: ["mra.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mra_notices",
            pageUrl: "https://mra.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "icb",
        label: "ইনভেস্টমেন্ট কর্পোরেশন অব বাংলাদেশ (আইসিবি)",
        domains: ["icb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "icb_notices",
            pageUrl: "https://icb.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "probashibank",
        label: "প্রবাসী কল্যাণ ব্যাংক",
        domains: ["probashibank.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "probashibank_notices",
            pageUrl: "https://probashibank.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "karmasangsthan",
        label: "কর্মসংস্থান ব্যাংক",
        domains: ["karmasangsthanbank.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "karmasangsthan_notices",
            pageUrl: "https://karmasangsthanbank.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "ansarvdpbank",
        label: "আনসার-ভিডিপি উন্নয়ন ব্যাংক",
        domains: ["ansarvdpbank.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ansarvdpbank_notices",
            pageUrl: "https://ansarvdpbank.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "sonalibank",
        label: "সোনালী ব্যাংক পিএলসি",
        domains: ["sonalibank.com.bd"],
        group: "ministry",
        feeds: [
          {
            id: "sonalibank_circular",
            pageUrl: "https://www.sonalibank.com.bd/circulars",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          },
          {
            id: "sonalibank_notices",
            pageUrl: "https://www.sonalibank.com.bd/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          }
        ]
      },
      {
        key: "janatabank",
        label: "জনতা ব্যাংক পিএলসি",
        domains: ["jb.com.bd", "janatabank-bd.com"],
        group: "ministry",
        feeds: [
          {
            id: "janatabank_circular",
            pageUrl: "https://www.jb.com.bd/circular",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          },
          {
            id: "janatabank_notice",
            pageUrl: "https://www.jb.com.bd/notice_board",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          }
        ]
      },
      {
        key: "agranibank",
        label: "অগ্রণী ব্যাংক পিএলসি",
        domains: ["agranibank.org"],
        group: "ministry",
        feeds: [
          {
            id: "agranibank_circular",
            pageUrl: "https://www.agranibank.org/index.php/circular",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          },
          {
            id: "agranibank_notice",
            pageUrl: "https://www.agranibank.org/index.php/notice",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          }
        ]
      },
      {
        key: "rupalibank",
        label: "রূপালী ব্যাংক পিএলসি",
        domains: ["rupalibank.org", "rupalibank.com.bd"],
        group: "ministry",
        feeds: [
          {
            id: "rupalibank_circular",
            pageUrl: "https://www.rupalibank.org/index.php/circular",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          },
          {
            id: "rupalibank_notice",
            pageUrl: "https://www.rupalibank.org/index.php/notice",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          }
        ]
      },
      {
        key: "bdbl",
        label: "বাংলাদেশ ডেভেলপমেন্ট ব্যাংক পিএলসি (বিডিবিএল)",
        domains: ["bdbl.com.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bdbl_notice",
            pageUrl: "https://www.bdbl.com.bd/notice-board",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          }
        ]
      },
      {
        key: "basicbank",
        label: "বেসিক ব্যাংক পিএলসি",
        domains: ["basicbankplc.com", "basicbanklimited.com"],
        group: "ministry",
        feeds: [
          {
            id: "basicbank_circular",
            pageUrl: "https://basicbankplc.com/circular",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          }
        ]
      },
      {
        key: "krishibank",
        label: "বাংলাদেশ কৃষি ব্যাংক (বিকেবি)",
        domains: ["krishibank.gov.bd", "krishibank.org.bd"],
        group: "ministry",
        feeds: [
          {
            id: "krishibank_notices",
            pageUrl: "https://krishibank.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          },
          {
            id: "krishibank_circular",
            pageUrl: "https://krishibank.gov.bd/site/view/circular",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "rakub",
        label: "রাজশাহী কৃষি উন্নয়ন ব্যাংক (রাকাব)",
        domains: ["rakub.org.bd"],
        group: "ministry",
        feeds: [
          {
            id: "rakub_notices",
            pageUrl: "https://www.rakub.org.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "pallisanchaybank",
        label: "পল্লী সঞ্চয় ব্যাংক",
        domains: ["pallisanchaybank.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "pallisanchaybank_notices",
            pageUrl: "https://www.pallisanchaybank.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "bhbfc",
        label: "বাংলাদেশ হাউস বিল্ডিং ফাইন্যান্স কর্পোরেশন (বিএইচবিএফসি)",
        domains: ["bhbfc.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bhbfc_notices",
            pageUrl: "https://bhbfc.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mof",
    label: "অর্থ মন্ত্রণালয় (অর্থ বিভাগ)",
    institutions: [
      {
        key: "mof_hq",
        label: "অর্থ বিভাগ (মূল মন্ত্রণালয়)",
        domains: ["mof.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mof_circular",
            pageUrl: "https://mof.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          },
          {
            id: "mof_circular_alt",
            pageUrl: "https://mof.gov.bd/site/view/circular",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "cga",
        label: "হিসাব মহানিয়ন্ত্রকের কার্যালয় (সিজিএ)",
        domains: ["cga.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "cga_notices",
            pageUrl: "https://cga.gov.bd/site/view/notices",
            defaultCategory: "আদেশ",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "ird",
    label: "অর্থ মন্ত্রণালয় (অভ্যন্তরীণ সম্পদ বিভাগ ও এনবিআর)",
    institutions: [
      {
        key: "nbr",
        label: "জাতীয় রাজস্ব বোর্ড (এনবিআর)",
        domains: ["nbr.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "nbr_sros_bn",
            pageUrl: "https://nbr.gov.bd/regulations/sros/all-sros/ban",
            defaultCategory: "গেজেট",
            language: "bn"
          },
          {
            id: "nbr_sros_en",
            pageUrl: "https://nbr.gov.bd/regulations/sros/all-sros/eng",
            defaultCategory: "গেজেট",
            language: "en"
          }
        ]
      },
      {
        key: "ird_hq",
        label: "অভ্যন্তরীণ সম্পদ বিভাগ",
        domains: ["ird.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ird_notices",
            pageUrl: "https://ird.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "nationalsavings",
        label: "জাতীয় সঞ্চয় অধিদপ্তর",
        domains: ["nationalsavings.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "nsd_notices",
            pageUrl: "https://nationalsavings.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "erd",
    label: "অর্থ মন্ত্রণালয় (অর্থনৈতিক সম্পর্ক বিভাগ)",
    institutions: [
      {
        key: "erd_hq",
        label: "অর্থনৈতিক সম্পর্ক বিভাগ (ইআরডি)",
        domains: ["erd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "erd_notices",
            pageUrl: "https://erd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "cabinet",
    label: "মন্ত্রিপরিষদ বিভাগ",
    institutions: [
      {
        key: "cabinet_hq",
        label: "মন্ত্রিপরিষদ বিভাগ",
        domains: ["cabinet.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "cabinet_notices",
            pageUrl: "https://cabinet.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          },
          {
            id: "cabinet_circular",
            pageUrl: "https://cabinet.gov.bd/site/view/circular",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mopa",
    label: "জনপ্রশাসন মন্ত্রণালয়",
    institutions: [
      {
        key: "mopa_hq",
        label: "জনপ্রশাসন মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mopa.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mopa_notices",
            pageUrl: "https://mopa.gov.bd/site/view/notices",
            defaultCategory: "আদেশ",
            language: "bn"
          }
        ]
      },
      {
        key: "bgpress",
        label: "বাংলাদেশ সরকারি মুদ্রণালয় (বিজি প্রেস / গেজেট)",
        domains: ["dpp.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bgpress_gazettes",
            pageUrl: "https://www.dpp.gov.bd/bgpress/index.php/document/gazettes",
            defaultCategory: "গেজেট",
            language: "bn"
          }
        ]
      },
      {
        key: "bpsc",
        label: "বাংলাদেশ সরকারি কর্ম কমিশন (বিপিএসসি)",
        domains: ["bpsc.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bpsc_notices",
            pageUrl: "https://bpsc.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "bpatc",
        label: "বাংলাদেশ লোক-প্রশাসন প্রশিক্ষণ কেন্দ্র (বিপিএটিসি)",
        domains: ["bpatc.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bpatc_notices",
            pageUrl: "https://bpatc.gov.bd/site/view/notices",
            defaultCategory: "আদেশ",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "pmo",
    label: "প্রধান উপদেষ্টার কার্যালয় / প্রধানমন্ত্রীর কার্যালয়",
    institutions: [
      {
        key: "pmo_hq",
        label: "প্রধান কার্যালয়",
        domains: ["pmo.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "pmo_notices",
            pageUrl: "https://pmo.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "bida",
        label: "বাংলাদেশ বিনিয়োগ উন্নয়ন কর্তৃপক্ষ (বিডা)",
        domains: ["bida.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bida_notices",
            pageUrl: "https://bida.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          }
        ]
      },
      {
        key: "beza",
        label: "বাংলাদেশ অর্থনৈতিক অঞ্চল কর্তৃপক্ষ (বেজা)",
        domains: ["beza.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "beza_notices",
            pageUrl: "https://beza.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "bepza",
        label: "বাংলাদেশ রপ্তানি প্রক্রিয়াকরণ এলাকা কর্তৃপক্ষ (বেপজা)",
        domains: ["bepza.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bepza_notices",
            pageUrl: "https://bepza.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          }
        ]
      },
      {
        key: "ngoab",
        label: "এনজিও বিষয়ক ব্যুরো",
        domains: ["ngoab.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ngoab_notices",
            pageUrl: "https://ngoab.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mopme",
    label: "প্রাথমিক ও গণশিক্ষা মন্ত্রণালয়",
    institutions: [
      {
        key: "mopme_hq",
        label: "প্রাথমিক ও গণশিক্ষা মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mopme.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mopme_notices",
            pageUrl: "https://mopme.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          },
          {
            id: "mopme_circular",
            pageUrl: "https://mopme.gov.bd/site/view/circular",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "dpe",
        label: "প্রাথমিক শিক্ষা অধিদপ্তর (ডিপিই)",
        domains: ["dpe.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dpe_notices",
            pageUrl: "https://dpe.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          },
          {
            id: "dpe_orders",
            pageUrl: "https://dpe.gov.bd/site/view/office_orders",
            defaultCategory: "আদেশ",
            language: "bn"
          }
        ]
      },
      {
        key: "nape",
        label: "জাতীয় প্রাথমিক শিক্ষা একাডেমি (নেপ)",
        domains: ["nape.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "nape_notices",
            pageUrl: "https://nape.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "bnfe",
        label: "উপানুষ্ঠানিক শিক্ষা ব্যুরো",
        domains: ["bnfe.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bnfe_notices",
            pageUrl: "https://bnfe.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "shed",
    label: "শিক্ষা মন্ত্রণালয় (মাধ্যমিক ও উচ্চশিক্ষা বিভাগ)",
    institutions: [
      {
        key: "shed_hq",
        label: "মাধ্যমিক ও উচ্চশিক্ষা বিভাগ (মন্ত্রণালয়)",
        domains: ["shed.gov.bd", "moedu.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "shed_notices",
            pageUrl: "https://shed.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          },
          {
            id: "shed_circular",
            pageUrl: "https://shed.gov.bd/site/view/circular",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "dshe",
        label: "মাধ্যমিক ও উচ্চশিক্ষা অধিদপ্তর (মাউশি)",
        domains: ["dshe.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dshe_notices",
            pageUrl: "https://dshe.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          },
          {
            id: "dshe_orders",
            pageUrl: "https://dshe.gov.bd/site/view/office_orders",
            defaultCategory: "আদেশ",
            language: "bn"
          }
        ]
      },
      {
        key: "ugc",
        label: "বাংলাদেশ বিশ্ববিদ্যালয় মঞ্জুরী কমিশন (ইউজিসি)",
        domains: ["ugc.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ugc_notices",
            pageUrl: "https://ugc.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "nctb",
        label: "জাতীয় শিক্ষাক্রম ও পাঠ্যপুস্তক বোর্ড (এনসিটিবি)",
        domains: ["nctb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "nctb_notices",
            pageUrl: "https://nctb.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "ntrca",
        label: "বেসরকারি শিক্ষক নিবন্ধন ও প্রত্যয়ন কর্তৃপক্ষ (এনটিআরসিএ)",
        domains: ["ntrca.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ntrca_notices",
            pageUrl: "https://ntrca.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "dhakaeducationboard",
        label: "মাধ্যমিক ও উচ্চমাধ্যমিক শিক্ষা বোর্ড, ঢাকা",
        domains: ["dhakaeducationboard.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dhakaboard_notices",
            pageUrl: "https://dhakaeducationboard.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "tmed",
    label: "শিক্ষা মন্ত্রণালয় (কারিগরি ও মাদ্রাসা শিক্ষা বিভাগ)",
    institutions: [
      {
        key: "tmed_hq",
        label: "কারিগরি ও মাদ্রাসা শিক্ষা বিভাগ",
        domains: ["tmed.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "tmed_notices",
            pageUrl: "https://tmed.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "dte",
        label: "কারিগরি শিক্ষা অধিদপ্তর",
        domains: ["techedu.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dte_notices",
            pageUrl: "https://techedu.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "bteb",
        label: "বাংলাদেশ কারিগরি শিক্ষা বোর্ড",
        domains: ["bteb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bteb_notices",
            pageUrl: "https://bteb.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "dme",
        label: "মাদ্রাসা শিক্ষা অধিদপ্তর",
        domains: ["dme.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dme_notices",
            pageUrl: "https://dme.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "bmeb",
        label: "বাংলাদেশ মাদ্রাসা শিক্ষা বোর্ড",
        domains: ["bmeb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bmeb_notices",
            pageUrl: "https://bmeb.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mha",
    label: "স্বরাষ্ট্র মন্ত্রণালয় (জননিরাপত্তা ও সুরক্ষা সেবা বিভাগ)",
    institutions: [
      {
        key: "mha_psd",
        label: "জননিরাপত্তা বিভাগ",
        domains: ["mhapsd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mhapsd_notices",
            pageUrl: "https://mhapsd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "mha_ssd",
        label: "সুরক্ষা সেবা বিভাগ",
        domains: ["ssd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ssd_notices",
            pageUrl: "https://ssd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "police",
        label: "বাংলাদেশ পুলিশ",
        domains: ["police.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "police_notices",
            pageUrl: "https://www.police.gov.bd/en/notice_board",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          }
        ]
      },
      {
        key: "dip",
        label: "ইমিগ্রেশন ও পাসপোর্ট অধিদপ্তর",
        domains: ["dip.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dip_notices",
            pageUrl: "https://dip.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "fireservice",
        label: "ফায়ার সার্ভিস ও সিভিল ডিফেন্স অধিদপ্তর",
        domains: ["fireservice.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "fireservice_notices",
            pageUrl: "https://fireservice.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "law",
    label: "আইন, বিচার ও সংসদ বিষয়ক মন্ত্রণালয়",
    institutions: [
      {
        key: "lawjusticediv",
        label: "আইন ও বিচার বিভাগ",
        domains: ["lawjusticediv.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "lawjustice_notices",
            pageUrl: "https://lawjusticediv.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "legislativediv",
        label: "লেজিসলেটিভ ও সংসদ বিষয়ক বিভাগ",
        domains: ["legislativediv.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "legislative_notices",
            pageUrl: "https://legislativediv.gov.bd/site/view/notices",
            defaultCategory: "গেজেট",
            language: "bn"
          }
        ]
      },
      {
        key: "supremecourt",
        label: "বাংলাদেশ সুপ্রীম কোর্ট",
        domains: ["supremecourt.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "supremecourt_notices",
            pageUrl: "https://www.supremecourt.gov.bd/web/index.php?page=notice_board.php",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          }
        ]
      }
    ]
  },
  {
    key: "planning",
    label: "পরিকল্পনা মন্ত্রণালয়",
    institutions: [
      {
        key: "plandiv",
        label: "পরিকল্পনা বিভাগ",
        domains: ["plandiv.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "plandiv_notices",
            pageUrl: "https://plandiv.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "imed",
        label: "বাস্তবায়ন পরিবীক্ষণ ও মূল্যায়ন বিভাগ (আইএমইডি)",
        domains: ["imed.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "imed_notices",
            pageUrl: "https://imed.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "cptu",
        label: "বাংলাদেশ পাবলিক প্রকিউরমেন্ট অথরিটি (বিপিপিএ / সিপিটিইউ)",
        domains: ["cptu.gov.bd", "bppa.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "cptu_notices",
            pageUrl: "https://cptu.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          }
        ]
      },
      {
        key: "bbs",
        label: "বাংলাদেশ পরিসংখ্যান ব্যুরো (বিবিএস)",
        domains: ["bbs.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bbs_notices",
            pageUrl: "https://bbs.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "lgd",
    label: "স্থানীয় সরকার, পল্লী উন্নয়ন ও সমবায় মন্ত্রণালয়",
    institutions: [
      {
        key: "lgd_hq",
        label: "স্থানীয় সরকার বিভাগ",
        domains: ["lgd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "lgd_notices",
            pageUrl: "https://lgd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "lged",
        label: "স্থানীয় সরকার প্রকৌশল অধিদপ্তর (এলজিইডি)",
        domains: ["lged.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "lged_notices",
            pageUrl: "https://lged.gov.bd/site/view/notices",
            defaultCategory: "আদেশ",
            language: "bn"
          }
        ]
      },
      {
        key: "dphe",
        label: "জনস্বাস্থ্য প্রকৌশল অধিদপ্তর (ডিপিএইচই)",
        domains: ["dphe.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dphe_notices",
            pageUrl: "https://dphe.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "rdcd",
        label: "পল্লী উন্নয়ন ও সমবায় বিভাগ",
        domains: ["rdcd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "rdcd_notices",
            pageUrl: "https://rdcd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mohfw",
    label: "স্বাস্থ্য ও পরিবার কল্যাণ মন্ত্রণালয়",
    institutions: [
      {
        key: "hsd",
        label: "স্বাস্থ্য সেবা বিভাগ",
        domains: ["hsd.gov.bd", "mohfw.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "hsd_notices",
            pageUrl: "https://hsd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "mefwd",
        label: "স্বাস্থ্য শিক্ষা ও পরিবার কল্যাণ বিভাগ",
        domains: ["mefwd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mefwd_notices",
            pageUrl: "https://mefwd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "dghs",
        label: "স্বাস্থ্য অধিদপ্তর",
        domains: ["dghs.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dghs_notices",
            pageUrl: "https://dghs.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "dgda",
        label: "ঔষধ প্রশাসন অধিদপ্তর",
        domains: ["dgda.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dgda_notices",
            pageUrl: "https://dgda.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "moa",
    label: "কৃষি মন্ত্রণালয়",
    institutions: [
      {
        key: "moa_hq",
        label: "কৃষি মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["moa.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "moa_notices",
            pageUrl: "https://moa.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "dae",
        label: "কৃষি সম্প্রসারণ অধিদপ্তর (ডিএই)",
        domains: ["dae.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dae_notices",
            pageUrl: "https://dae.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "badc",
        label: "বাংলাদেশ কৃষি উন্নয়ন কর্পোরেশন (বিএডিসি)",
        domains: ["badc.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "badc_notices",
            pageUrl: "https://badc.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mofood",
    label: "খাদ্য মন্ত্রণালয়",
    institutions: [
      {
        key: "mofood_hq",
        label: "খাদ্য মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mofood.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mofood_notices",
            pageUrl: "https://mofood.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "dgfood",
        label: "খাদ্য অধিদপ্তর",
        domains: ["dgfood.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dgfood_notices",
            pageUrl: "https://dgfood.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mincom",
    label: "বাণিজ্য মন্ত্রণালয়",
    institutions: [
      {
        key: "mincom_hq",
        label: "বাণিজ্য মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mincom.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mincom_notices",
            pageUrl: "https://mincom.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "tcb",
        label: "ট্রেডিং কর্পোরেশন অব বাংলাদেশ (টিসিবি)",
        domains: ["tcb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "tcb_notices",
            pageUrl: "https://tcb.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "rjsc",
        label: "যৌথ মূলধন কোম্পানি ও ফার্মসমূহের পরিদপ্তর (আরজেএসসি)",
        domains: ["roc.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "rjsc_notices",
            pageUrl: "https://roc.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "epb",
        label: "রপ্তানি উন্নয়ন ব্যুরো (ইপিবি)",
        domains: ["epb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "epb_notices",
            pageUrl: "https://epb.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          }
        ]
      },
      {
        key: "dncrp",
        label: "জাতীয় ভোক্তা-অধিকার সংরক্ষণ অধিদপ্তর",
        domains: ["dncrp.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dncrp_notices",
            pageUrl: "https://dncrp.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "moind",
    label: "শিল্প মন্ত্রণালয়",
    institutions: [
      {
        key: "moind_hq",
        label: "শিল্প মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["moind.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "moind_notices",
            pageUrl: "https://moind.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "bsti",
        label: "বাংলাদেশ স্ট্যান্ডার্ডস অ্যান্ড টেস্টিং ইনস্টিটিউশন (বিএসটিআই)",
        domains: ["bsti.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bsti_notices",
            pageUrl: "https://bsti.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "bscic",
        label: "বাংলাদেশ ক্ষুদ্র ও কুটির শিল্প করপোরেশন (বিসিক)",
        domains: ["bscic.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bscic_notices",
            pageUrl: "https://bscic.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "bcic",
        label: "বাংলাদেশ কেমিক্যাল ইন্ডাস্ট্রিজ করপোরেশন (বিসিআইসি)",
        domains: ["bcic.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bcic_notices",
            pageUrl: "https://bcic.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "motj",
    label: "বস্ত্র ও পাট মন্ত্রণালয়",
    institutions: [
      {
        key: "bjmc",
        label: "বাংলাদেশ পাটকল করপোরেশন (বিজেএমসি)",
        domains: ["bjmc.gov.bd", "bjmc.portal.gov.bd"],
        group: "bjmc",
        feeds: [
          {
            id: "bjmc_notices",
            pageUrl: "https://bjmc.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          },
          {
            id: "bjmc_orders",
            pageUrl: "https://bjmc.gov.bd/site/view/office_orders",
            defaultCategory: "আদেশ",
            language: "bn"
          }
        ]
      },
      {
        key: "motj_hq",
        label: "বস্ত্র ও পাট মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["motj.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "motj_notices",
            pageUrl: "https://motj.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "dot",
        label: "বস্ত্র অধিদপ্তর",
        domains: ["dot.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dot_notices",
            pageUrl: "https://dot.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mpemr",
    label: "বিদ্যুৎ, জ্বালানি ও খনিজ সম্পদ মন্ত্রণালয়",
    institutions: [
      {
        key: "powerdiv",
        label: "বিদ্যুৎ বিভাগ",
        domains: ["powerdivision.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "powerdiv_notices",
            pageUrl: "https://powerdivision.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "emrd",
        label: "জ্বালানি ও খনিজ সম্পদ বিভাগ",
        domains: ["emrd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "emrd_notices",
            pageUrl: "https://emrd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "bpdb",
        label: "বাংলাদেশ বিদ্যুৎ উন্নয়ন বোর্ড (বিপিডিবি)",
        domains: ["bpdb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bpdb_notices",
            pageUrl: "https://bpdb.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "breb",
        label: "বাংলাদেশ পল্লী বিদ্যুতায়ন বোর্ড (বিআরইবি)",
        domains: ["reb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "breb_notices",
            pageUrl: "https://reb.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "petrobangla",
        label: "পেট্রোবাংলা",
        domains: ["petrobangla.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "petrobangla_notices",
            pageUrl: "https://petrobangla.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "rthd",
    label: "সড়ক পরিবহন ও সেতু মন্ত্রণালয়",
    institutions: [
      {
        key: "rthd_hq",
        label: "সড়ক পরিবহন ও মহাসড়ক বিভাগ",
        domains: ["rthd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "rthd_notices",
            pageUrl: "https://rthd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "bridgesdiv",
        label: "সেতু বিভাগ ও বাংলাদেশ সেতু কর্তৃপক্ষ",
        domains: ["bridgesdivision.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bridgesdiv_notices",
            pageUrl: "https://bridgesdivision.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "rhd",
        label: "সড়ক ও জনপথ অধিদপ্তর",
        domains: ["rhd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "rhd_notices",
            pageUrl: "https://rhd.gov.bd/site/view/notices",
            defaultCategory: "আদেশ",
            language: "bn"
          }
        ]
      },
      {
        key: "brta",
        label: "বাংলাদেশ সড়ক পরিবহন কর্তৃপক্ষ (বিআরটিএ)",
        domains: ["brta.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "brta_notices",
            pageUrl: "https://brta.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mor",
    label: "রেলপথ মন্ত্রণালয়",
    institutions: [
      {
        key: "mor_hq",
        label: "রেলপথ মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mor.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mor_notices",
            pageUrl: "https://mor.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "railway",
        label: "বাংলাদেশ রেলওয়ে",
        domains: ["railway.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "railway_notices",
            pageUrl: "https://railway.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mos",
    label: "নৌপরিবহন মন্ত্রণালয়",
    institutions: [
      {
        key: "mos_hq",
        label: "নৌপরিবহন মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mos.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mos_notices",
            pageUrl: "https://mos.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "biwta",
        label: "বিআইডব্লিউটিএ",
        domains: ["biwta.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "biwta_notices",
            pageUrl: "https://biwta.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "cpa",
        label: "চট্টগ্রাম বন্দর কর্তৃপক্ষ",
        domains: ["cpa.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "cpa_notices",
            pageUrl: "https://cpa.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          }
        ]
      }
    ]
  },
  {
    key: "mocat",
    label: "বেসামরিক বিমান পরিবহন ও পর্যটন মন্ত্রণালয়",
    institutions: [
      {
        key: "mocat_hq",
        label: "বেসামরিক বিমান পরিবহন ও পর্যটন মন্ত্রণালয়",
        domains: ["mocat.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mocat_notices",
            pageUrl: "https://mocat.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "caab",
        label: "বাংলাদেশ বেসামরিক বিমান চলাচল কর্তৃপক্ষ (বেবিচক)",
        domains: ["caab.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "caab_notices",
            pageUrl: "https://caab.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          }
        ]
      }
    ]
  },
  {
    key: "ptd_ict",
    label: "ডাক, টেলিযোগাযোগ ও তথ্যপ্রযুক্তি মন্ত্রণালয়",
    institutions: [
      {
        key: "ptd_hq",
        label: "ডাক ও টেলিযোগাযোগ বিভাগ",
        domains: ["ptd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ptd_notices",
            pageUrl: "https://ptd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "ictd",
        label: "তথ্য ও যোগাযোগ প্রযুক্তি বিভাগ",
        domains: ["ictd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ictd_notices",
            pageUrl: "https://ictd.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "btrc",
        label: "বাংলাদেশ টেলিযোগাযোগ নিয়ন্ত্রণ কমিশন (বিটিআরসি)",
        domains: ["btrc.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "btrc_notices",
            pageUrl: "https://btrc.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "mixed"
          }
        ]
      },
      {
        key: "bcc",
        label: "বাংলাদেশ কম্পিউটার কাউন্সিল (বিসিসি)",
        domains: ["bcc.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bcc_notices",
            pageUrl: "https://bcc.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "moi",
    label: "তথ্য ও সম্প্রচার মন্ত্রণালয়",
    institutions: [
      {
        key: "moi_hq",
        label: "তথ্য ও সম্প্রচার মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["moi.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "moi_notices",
            pageUrl: "https://moi.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "pid",
        label: "তথ্য অধিদফতর (পিআইডি)",
        domains: ["pressinform.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "pid_notices",
            pageUrl: "https://pressinform.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mohpw",
    label: "গৃহায়ন ও গণপূর্ত মন্ত্রণালয়",
    institutions: [
      {
        key: "mohpw_hq",
        label: "গৃহায়ন ও গণপূর্ত মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mohpw.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mohpw_notices",
            pageUrl: "https://mohpw.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "pwd",
        label: "গণপূর্ত অধিদপ্তর (পিডব্লিউডি)",
        domains: ["pwd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "pwd_notices",
            pageUrl: "https://pwd.gov.bd/site/view/notices",
            defaultCategory: "আদেশ",
            language: "bn"
          }
        ]
      },
      {
        key: "rajuk",
        label: "রাজধানী উন্নয়ন কর্তৃপক্ষ (রাজউক)",
        domains: ["rajuk.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "rajuk_notices",
            pageUrl: "https://rajuk.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "minland",
    label: "ভূমি মন্ত্রণালয়",
    institutions: [
      {
        key: "minland_hq",
        label: "ভূমি মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["minland.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "minland_notices",
            pageUrl: "https://minland.gov.bd/site/view/notices",
            defaultCategory: "পরিপত্র",
            language: "bn"
          }
        ]
      },
      {
        key: "dlrs",
        label: "ভূমি রেকর্ড ও জরিপ অধিদপ্তর",
        domains: ["dlrs.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dlrs_notices",
            pageUrl: "https://dlrs.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "lrb",
        label: "ভূমি সংস্কার বোর্ড",
        domains: ["lrb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "lrb_notices",
            pageUrl: "https://lrb.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mowr",
    label: "পানি সম্পদ মন্ত্রণালয়",
    institutions: [
      {
        key: "mowr_hq",
        label: "পানি সম্পদ মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mowr.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mowr_notices",
            pageUrl: "https://mowr.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "bwdb",
        label: "বাংলাদেশ পানি উন্নয়ন বোর্ড (পাউবো)",
        domains: ["bwdb.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bwdb_notices",
            pageUrl: "https://bwdb.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "moef",
    label: "পরিবেশ, বন ও জলবায়ু পরিবর্তন মন্ত্রণালয়",
    institutions: [
      {
        key: "moef_hq",
        label: "পরিবেশ, বন ও জলবায়ু পরিবর্তন মন্ত্রণালয়",
        domains: ["moef.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "moef_notices",
            pageUrl: "https://moef.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "doe",
        label: "পরিবেশ অধিদপ্তর",
        domains: ["doe.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "doe_notices",
            pageUrl: "https://doe.gov.bd/site/view/notices",
            defaultCategory: "সার্কুলার",
            language: "bn"
          }
        ]
      },
      {
        key: "bforest",
        label: "বন অধিদপ্তর",
        domains: ["bforest.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bforest_notices",
            pageUrl: "https://bforest.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mofl",
    label: "মৎস্য ও প্রাণিসম্পদ মন্ত্রণালয়",
    institutions: [
      {
        key: "mofl_hq",
        label: "মৎস্য ও প্রাণিসম্পদ মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mofl.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mofl_notices",
            pageUrl: "https://mofl.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "fisheries",
        label: "মৎস্য অধিদপ্তর",
        domains: ["fisheries.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "fisheries_notices",
            pageUrl: "https://fisheries.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "dls",
        label: "প্রাণিসম্পদ অধিদপ্তর",
        domains: ["dls.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dls_notices",
            pageUrl: "https://dls.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "modmr",
    label: "দুর্যোগ ব্যবস্থাপনা ও ত্রাণ মন্ত্রণালয়",
    institutions: [
      {
        key: "modmr_hq",
        label: "দুর্যোগ ব্যবস্থাপনা ও ত্রাণ মন্ত্রণালয়",
        domains: ["modmr.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "modmr_notices",
            pageUrl: "https://modmr.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "ddm",
        label: "দুর্যোগ ব্যবস্থাপনা অধিদপ্তর",
        domains: ["ddm.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ddm_notices",
            pageUrl: "https://ddm.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "msw",
    label: "সমাজকল্যাণ মন্ত্রণালয়",
    institutions: [
      {
        key: "msw_hq",
        label: "সমাজকল্যাণ মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["msw.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "msw_notices",
            pageUrl: "https://msw.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "dss",
        label: "সমাজসেবা অধিদফতর",
        domains: ["dss.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dss_notices",
            pageUrl: "https://dss.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mowca",
    label: "মহিলা ও শিশু বিষয়ক মন্ত্রণালয়",
    institutions: [
      {
        key: "mowca_hq",
        label: "মহিলা ও শিশু বিষয়ক মন্ত্রণালয়",
        domains: ["mowca.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mowca_notices",
            pageUrl: "https://mowca.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "dwa",
        label: "মহিলা বিষয়ক অধিদপ্তর",
        domains: ["dwa.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dwa_notices",
            pageUrl: "https://dwa.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mole",
    label: "শ্রম ও কর্মসংস্থান মন্ত্রণালয়",
    institutions: [
      {
        key: "mole_hq",
        label: "শ্রম ও কর্মসংস্থান মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mole.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mole_notices",
            pageUrl: "https://mole.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "dife",
        label: "কলকারখানা ও প্রতিষ্ঠান পরিদর্শন অধিদপ্তর",
        domains: ["dife.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dife_notices",
            pageUrl: "https://dife.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "dol",
        label: "শ্রম অধিদপ্তর",
        domains: ["dol.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dol_notices",
            pageUrl: "https://dol.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "probashi",
    label: "প্রবাসী কল্যাণ ও বৈদেশিক কর্মসংস্থান মন্ত্রণালয়",
    institutions: [
      {
        key: "probashi_hq",
        label: "প্রবাসী কল্যাণ ও বৈদেশিক কর্মসংস্থান মন্ত্রণালয়",
        domains: ["probashi.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "probashi_notices",
            pageUrl: "https://probashi.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "bmet",
        label: "জনশক্তি কর্মসংস্থান ও প্রশিক্ষণ ব্যুরো (বিএমইটি)",
        domains: ["bmet.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bmet_notices",
            pageUrl: "https://bmet.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "moysports",
    label: "যুব ও ক্রীড়া মন্ত্রণালয়",
    institutions: [
      {
        key: "moysports_hq",
        label: "যুব ও ক্রীড়া মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["moysports.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "moysports_notices",
            pageUrl: "https://moysports.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "dyd",
        label: "যুব উন্নয়ন অধিদপ্তর",
        domains: ["dyd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "dyd_notices",
            pageUrl: "https://dyd.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mora",
    label: "ধর্ম বিষয়ক মন্ত্রণালয়",
    institutions: [
      {
        key: "mora_hq",
        label: "ধর্ম বিষয়ক মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mora.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mora_notices",
            pageUrl: "https://mora.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "islamicfoundation",
        label: "ইসলামিক ফাউন্ডেশন",
        domains: ["islamicfoundation.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "if_notices",
            pageUrl: "https://islamicfoundation.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "moca",
    label: "সংস্কৃতি বিষয়ক মন্ত্রণালয়",
    institutions: [
      {
        key: "moca_hq",
        label: "সংস্কৃতি বিষয়ক মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["moca.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "moca_notices",
            pageUrl: "https://moca.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "shilpakala",
        label: "বাংলাদেশ শিল্পকলা একাডেমি",
        domains: ["shilpakala.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "shilpakala_notices",
            pageUrl: "https://shilpakala.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "most",
    label: "বিজ্ঞান ও প্রযুক্তি মন্ত্রণালয়",
    institutions: [
      {
        key: "most_hq",
        label: "বিজ্ঞান ও প্রযুক্তি মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["most.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "most_notices",
            pageUrl: "https://most.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "baec",
        label: "বাংলাদেশ পরমাণু শক্তি কমিশন",
        domains: ["baec.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "baec_notices",
            pageUrl: "https://baec.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      },
      {
        key: "bcsir",
        label: "বাংলাদেশ বিজ্ঞান ও শিল্প গবেষণা পরিষদ (বিসিএসআইআর)",
        domains: ["bcsir.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bcsir_notices",
            pageUrl: "https://bcsir.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "molwa",
    label: "মুক্তিযুদ্ধ বিষয়ক মন্ত্রণালয়",
    institutions: [
      {
        key: "molwa_hq",
        label: "মুক্তিযুদ্ধ বিষয়ক মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["molwa.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "molwa_notices",
            pageUrl: "https://molwa.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "jamuka",
        label: "জাতীয় মুক্তিযোদ্ধা কাউন্সিল (জামুকা)",
        domains: ["jamuka.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "jamuka_notices",
            pageUrl: "https://jamuka.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mochta",
    label: "পার্বত্য চট্টগ্রাম বিষয়ক মন্ত্রণালয়",
    institutions: [
      {
        key: "mochta_hq",
        label: "পার্বত্য চট্টগ্রাম বিষয়ক মন্ত্রণালয়",
        domains: ["mochta.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mochta_notices",
            pageUrl: "https://mochta.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "mofa",
    label: "পররাষ্ট্র মন্ত্রণালয়",
    institutions: [
      {
        key: "mofa_hq",
        label: "পররাষ্ট্র মন্ত্রণালয়",
        domains: ["mofa.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mofa_notices",
            pageUrl: "https://mofa.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "mixed"
          }
        ]
      }
    ]
  },
  {
    key: "mod",
    label: "প্রতিরক্ষা মন্ত্রণালয়",
    institutions: [
      {
        key: "mod_hq",
        label: "প্রতিরক্ষা মন্ত্রণালয় (মূল মন্ত্রণালয়)",
        domains: ["mod.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "mod_notices",
            pageUrl: "https://mod.gov.bd/site/view/notices",
            defaultCategory: "প্রজ্ঞাপন",
            language: "bn"
          }
        ]
      },
      {
        key: "bmd",
        label: "বাংলাদেশ আবহাওয়া অধিদপ্তর",
        domains: ["bmd.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "bmd_notices",
            pageUrl: "https://bmd.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  },
  {
    key: "election_parliament",
    label: "নির্বাচন কমিশন, সংসদ সচিবালয় ও দুর্নীতি দমন কমিশন",
    institutions: [
      {
        key: "ecs",
        label: "বাংলাদেশ নির্বাচন কমিশন",
        domains: ["ecs.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "ecs_notices",
            pageUrl: "https://ecs.gov.bd/site/view/notices",
            defaultCategory: "গেজেট",
            language: "bn"
          }
        ]
      },
      {
        key: "parliament",
        label: "বাংলাদেশ জাতীয় সংসদ সচিবালয়",
        domains: ["parliament.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "parliament_notices",
            pageUrl: "https://parliament.gov.bd/site/view/notices",
            defaultCategory: "গেজেট",
            language: "bn"
          }
        ]
      },
      {
        key: "acc",
        label: "দুর্নীতি দমন কমিশন (দুদক)",
        domains: ["acc.gov.bd"],
        group: "ministry",
        feeds: [
          {
            id: "acc_notices",
            pageUrl: "https://acc.gov.bd/site/view/notices",
            defaultCategory: "বিজ্ঞপ্তি",
            language: "bn"
          }
        ]
      }
    ]
  }
];

export const OFFICIAL_FEED_SOURCES: OfficialFeedSource[] = OFFICIAL_MINISTRIES.flatMap((m) =>
  m.institutions.flatMap((inst) =>
    inst.feeds.map((f) => ({
      id: f.id,
      group: inst.group,
      filterKey: inst.key,
      ministryKey: m.key,
      authority: inst.label,
      pageUrl: f.pageUrl,
      defaultCategory: f.defaultCategory,
      language: f.language
    }))
  )
);

export const ALL_OFFICIAL_INSTITUTIONS: Array<OfficialInstitutionDef & { ministryKey: string; ministryLabel: string }> =
  OFFICIAL_MINISTRIES.flatMap((m) =>
    m.institutions.map((inst) => ({
      ...inst,
      ministryKey: m.key,
      ministryLabel: m.label
    }))
  );

export const VALID_OFFICIAL_FILTER_KEYS: Set<string> = new Set([
  ...OFFICIAL_MINISTRIES.map((m) => m.key),
  ...ALL_OFFICIAL_INSTITUTIONS.map((inst) => inst.key)
]);

export const INSTITUTION_BY_KEY: Record<string, OfficialInstitutionDef & { ministryKey: string; ministryLabel: string }> =
  Object.fromEntries(ALL_OFFICIAL_INSTITUTIONS.map((inst) => [inst.key, inst]));

export const MINISTRY_BY_KEY: Record<string, OfficialMinistryDef> = Object.fromEntries(
  OFFICIAL_MINISTRIES.map((m) => [m.key, m])
);

export const expandMinistryOrInstitutionKeys = (keys: string[]): string[] => {
  const expanded: string[] = [];
  for (const k of keys) {
    if (INSTITUTION_BY_KEY[k]) {
      if (!expanded.includes(k)) expanded.push(k);
    } else if (MINISTRY_BY_KEY[k]) {
      for (const inst of MINISTRY_BY_KEY[k].institutions) {
        if (!expanded.includes(inst.key)) expanded.push(inst.key);
      }
    }
  }
  return expanded;
};

export const inferFilterKeyFromHostname = (hostname: string): OfficialFilterKey | undefined => {
  const h = (hostname || "").toLowerCase().replace(/^www\./, "");
  if (!h) return undefined;
  for (const inst of ALL_OFFICIAL_INSTITUTIONS) {
    for (const dom of inst.domains) {
      const d = dom.toLowerCase();
      if (h === d || h.endsWith(`.${d}`)) {
        return inst.key;
      }
    }
  }
  return undefined;
};

export const filterKeyToSiteExpr = (key: OfficialFilterKey): string => {
  const inst = INSTITUTION_BY_KEY[key];
  if (inst && inst.domains.length > 0) {
    if (inst.domains.length === 1) return `site:${inst.domains[0]}`;
    return `(${inst.domains.map((d) => `site:${d}`).join(" OR ")})`;
  }
  const min = MINISTRY_BY_KEY[key];
  if (min) {
    const doms = Array.from(new Set(min.institutions.flatMap((i) => i.domains))).slice(0, 6);
    if (doms.length > 0) {
      return doms.length === 1 ? `site:${doms[0]}` : `(${doms.map((d) => `site:${d}`).join(" OR ")})`;
    }
  }
  return "site:gov.bd";
};
