/**
 * Copy about the data behind the numbers. This build makes no claim that prices are real recorded sales, because the
 * desk has not proved real sold data in production. No dash characters in any string here.
 */
export interface DataCopy {
  intro: string;
  stepTwoLead: string;
  stepTwoRest: string;
  paywallBenefit: string;
}

export const DATA_COPY: DataCopy = {
  intro: "Photograph or scan an item and see whether the tag price leaves you a profit, after fees and shipping.",
  stepTwoLead: "See the price picture.",
  stepTwoRest: "The middle price and the range, when the data service finds enough matching sales.",
  paywallBenefit: "Price math with fees and shipping.",
};
