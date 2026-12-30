export const documentVendors = [
  { id: 'ericsson', name: 'Ericsson', reader: 'Alex', extension: 'ALX, PDF, Word, PPTX', path: 'F:\\Alex' },
  { id: 'zte', name: 'ZTE', reader: 'eReader', extension: 'ZED, PDF, Word, PPTX', path: 'F:\\Library\\ZTE_Alex' },
  { id: 'huawei', name: 'Huawei', reader: 'Carrier Support', extension: 'PDF, Word, PPTX', path: 'F:\\Library\\Huawei' },
  { id: 'mentor', name: 'Mentor', reader: 'Ultima Mentor', extension: 'CHM, PDF, Word, PPTX', path: 'F:\\Library\\Mentor' },
  { id: 'ranplan', name: 'RanPlan', reader: 'Thư viện kỹ thuật', extension: 'PDF, Word, Excel, PPTX', path: 'F:\\Library\\RanPlan' },
  { id: 'cellplanning', name: 'Cell Planning', reader: 'Thư viện kỹ thuật', extension: 'PDF, Word, Excel, PPTX', path: 'F:\\Library\\CellPlanning' },
  { id: 'nokia', name: 'Nokia', reader: 'Thư viện kỹ thuật', extension: 'PDF, Word, Excel, PPTX', path: 'F:\\Library\\Nokia' },
  { id: 'telecom', name: 'Viễn thông', reader: 'Đa hãng', extension: 'PDF, Word, Excel, PPTX', path: 'F:\\Library\\VienThong' },
] as const;

export const vendorFilters = [{ id: 'all', name: 'Tất cả' }, ...documentVendors] as const;
export type SourceVendor = (typeof documentVendors)[number]['id'];
export type VendorFilter = 'all' | SourceVendor;

export function getDocumentVendor(slug: string) {
  return documentVendors.find((vendor) => vendor.id === slug) ?? documentVendors[0];
}
