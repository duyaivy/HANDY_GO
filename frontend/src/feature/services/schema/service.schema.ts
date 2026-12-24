import { ServiceSuggestionGroup } from "@/shared/validators/suggestion-groups.schema";

export type ServiceResType = {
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
  createdAt: string;
  updatedAt: string;
  category?: {
    id: string;
    name: string;
    imageUrl: string | null;
    parentId?: string | null;
    isActive?: boolean;
    suggestionGroups?: ServiceSuggestionGroup[] | null;
  };
};
export type ServiceDetailResType = ServiceResType;

export type CreateServiceBodyType = {
  categoryId: string;
  name: string;
  description: string | null;
  iconUrl: string | null;
  isActive: boolean;
  basePriceMin?: number;
  basePriceMax?: number;
  inspectionFee?: number;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
};

export type UpdateServiceBodyType = {
  categoryId?: string;
  name?: string;
  description?: string | null;
  iconUrl?: string | null;
  isActive?: boolean;
  basePriceMin?: number;
  basePriceMax?: number;
  inspectionFee?: number;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
};