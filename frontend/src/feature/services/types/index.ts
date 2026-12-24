
import { ServiceSuggestionGroup } from "@/shared/validators/suggestion-groups.schema";

export interface ServiceItem {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  isActive: boolean;
  basePriceMin?: string | null;
  basePriceMax?: string | null;
  inspectionFee?: string | null;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
  category?: {
    id: string;
    name: string;
    imageUrl?: string | null;
    suggestionGroups?: ServiceSuggestionGroup[] | null;
  };
  createdAt: string;
  updatedAt: string;
}

export interface ServiceCategory {
  id: string;
  name: string;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
}

export interface ServiceFormData {
  categoryId: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  isActive: boolean;
  basePriceMin?: number;
  basePriceMax?: number;
  inspectionFee?: number;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
}
