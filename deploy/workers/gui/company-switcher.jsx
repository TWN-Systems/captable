import {usePathname} from "./platform.jsx";
export function CompanySwitcher({companies,publicId}){
 const path=usePathname();
 const suffix=path.replace(/^\/company(?:\/[0-9a-f-]{36})?(?:\/|$)/,"");
 return <label className="ml-3 flex flex-1 items-center min-w-0"><span className="sr-only">Choose company</span><select aria-label="Choose company" value={publicId} className="bg-transparent rounded px-2 py-1 text-sm font-semibold max-w-44" onChange={e=>{const selected=e.target.value;if(selected==="new")location.assign("/company/new");else if(selected!==publicId)location.assign("/"+selected+(suffix&&suffix!=="new"?"/"+suffix:""));}}>
  {companies.map(({company})=><option key={company.publicId} value={company.publicId}>{company.name}</option>)}<option value="new">Create Company</option>
 </select></label>
}
