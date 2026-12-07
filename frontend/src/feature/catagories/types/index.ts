import { ServiceSuggestionGroup } from "@/shared/validators/suggestion-groups.schema";

export interface CategoryItem {
  id: string;
  parentId: string | null;
  name: string;
  description: string | null;
  imageUrl: string | null;
  isActive: boolean;
  suggestionGroups?: ServiceSuggestionGroup[] | null;
  createdAt: string;
  updatedAt: string;

  // Số lượng dịch vụ thuộc danh mục, tính từ bảng services
  servicesCount: number;

  // Mã hiển thị tự quy ước ở frontend, không phải cột DB
  code?: string;
}
