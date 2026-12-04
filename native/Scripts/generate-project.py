#!/usr/bin/env python3
"""Generate a dependency-free, four-target Xcode project. No XcodeGen required."""
from pathlib import Path
import hashlib
import json
import plistlib
import re

root = Path(__file__).resolve().parents[1]
objects = {}
def write_if_changed(path, content):
    data = content.encode('utf-8') if isinstance(content, str) else content
    if not path.exists() or path.read_bytes() != data:
        path.write_bytes(data)
def uid(name): return hashlib.sha1(name.encode()).hexdigest()[:24].upper()
def add(label, isa, **fields):
    identifier = uid(label); objects[identifier] = {'isa': isa, **fields}; return identifier
def file(path, filetype): return add('file:'+path, 'PBXFileReference', lastKnownFileType=filetype, path=path, sourceTree='<group>')
shared = sorted(str(p.relative_to(root)) for p in (root/'Shared').glob('*.swift'))
app = sorted(str(p.relative_to(root)) for p in (root/'App').glob('*.swift'))
widget = sorted(str(p.relative_to(root)) for p in (root/'Widget').glob('*.swift'))
refs = {p:file(p,'sourcecode.swift') for p in shared+app+widget}
config = file('Config/Signing.xcconfig', 'text.xcconfig')
common = {'CLANG_ENABLE_MODULES':'YES','SWIFT_VERSION':'5.0','CODE_SIGN_STYLE':'Automatic','MARKETING_VERSION':'1.0.0','CURRENT_PROJECT_VERSION':'1','ENABLE_USER_SCRIPT_SANDBOXING':'YES','GENERATE_INFOPLIST_FILE':'NO','SUPPORTED_PLATFORMS':'','SWIFT_EMIT_LOC_STRINGS':'YES'}
project_id = uid('project'); target_ids = {}
products = []
targets = []
for platform in ['iOS','Mac']:
    mac = platform == 'Mac'
    for kind in ['Widget','App']:
        extension = kind == 'Widget'; name = 'RelativeClock'+platform+('Widget' if extension else '')
        target_ids[(platform,kind)] = uid('target:'+name)
        product = add('product:'+name,'PBXFileReference',explicitFileType='wrapper.app-extension' if extension else 'wrapper.application',includeInIndex=0,path='RelativeClockWidget.appex' if extension else 'RelativeClock.app',sourceTree='BUILT_PRODUCTS_DIR'); products.append(product)
        sources = shared+(widget if extension else app)
        build_files = [add('build:'+name+':'+p,'PBXBuildFile',fileRef=refs[p]) for p in sources]
        source_phase = add('sources:'+name,'PBXSourcesBuildPhase',buildActionMask=2147483647,files=build_files,runOnlyForDeploymentPostprocessing=0)
        frameworks = add('frameworks:'+name,'PBXFrameworksBuildPhase',buildActionMask=2147483647,files=[],runOnlyForDeploymentPostprocessing=0)
        resources = add('resources:'+name,'PBXResourcesBuildPhase',buildActionMask=2147483647,files=[],runOnlyForDeploymentPostprocessing=0)
        phases = [source_phase,frameworks,resources]; dependencies=[]
        if not extension:
            extension_target = target_ids[(platform,'Widget')]
            extension_product = uid('product:RelativeClock'+platform+'Widget')
            embed_file = add('embed-file:'+name,'PBXBuildFile',fileRef=extension_product,settings={'ATTRIBUTES':['RemoveHeadersOnCopy']})
            phases.append(add('embed:'+name,'PBXCopyFilesBuildPhase',buildActionMask=2147483647,dstPath='',dstSubfolderSpec=13,files=[embed_file],name='Embed Widget Extension',runOnlyForDeploymentPostprocessing=0))
            proxy = add('proxy:'+name,'PBXContainerItemProxy',containerPortal=project_id,proxyType=1,remoteGlobalIDString=extension_target,remoteInfo='RelativeClock'+platform+'Widget')
            dependencies.append(add('dep:'+name,'PBXTargetDependency',target=extension_target,targetProxy=proxy))
        build_settings = {**common,'PRODUCT_NAME':'RelativeClockWidget' if extension else 'RelativeClock','PRODUCT_BUNDLE_IDENTIFIER':'$(BUNDLE_PREFIX).native'+('.widgets' if extension else ''),'INFOPLIST_FILE':'Config/Widget.plist' if extension else 'Config/App.plist','CODE_SIGN_ENTITLEMENTS':'Config/'+platform+'.entitlements','SKIP_INSTALL':'YES' if extension else 'NO','SDKROOT':'macosx' if mac else 'iphoneos','SUPPORTED_PLATFORMS':'macosx' if mac else 'iphoneos iphonesimulator','LD_RUNPATH_SEARCH_PATHS':'$(inherited) @executable_path/../Frameworks @executable_path/../../../../Frameworks' if mac else '$(inherited) @executable_path/Frameworks @executable_path/../../Frameworks'}
        if mac: build_settings['MACOSX_DEPLOYMENT_TARGET']='15.0'
        else: build_settings.update(IPHONEOS_DEPLOYMENT_TARGET='18.0',TARGETED_DEVICE_FAMILY='1',SUPPORTS_MACCATALYST='NO')
        if extension: build_settings['APPLICATION_EXTENSION_API_ONLY']='YES'
        configs=[]
        for mode in ['Debug','Release']:
            settings={**build_settings,'SWIFT_OPTIMIZATION_LEVEL':'-Onone' if mode=='Debug' else '-O','DEBUG_INFORMATION_FORMAT':'dwarf' if mode=='Debug' else 'dwarf-with-dsym'}
            if mode=='Debug': settings['SWIFT_ACTIVE_COMPILATION_CONDITIONS']='DEBUG'
            configs.append(add('config:'+name+mode,'XCBuildConfiguration',baseConfigurationReference=config,buildSettings=settings,name=mode))
        configuration_list=add('configs:'+name,'XCConfigurationList',buildConfigurations=configs,defaultConfigurationIsVisible=0,defaultConfigurationName='Release')
        targets.append(add('target:'+name,'PBXNativeTarget',buildConfigurationList=configuration_list,buildPhases=phases,buildRules=[],dependencies=dependencies,name=name,productName='RelativeClockWidget' if extension else 'RelativeClock',productReference=product,productType='com.apple.product-type.app-extension' if extension else 'com.apple.product-type.application'))
products_group=add('products','PBXGroup',children=products,name='Products',sourceTree='<group>')
main_group=add('main','PBXGroup',children=[*refs.values(),config,products_group],sourceTree='<group>')
project_configs=[add('project-config:'+mode,'XCBuildConfiguration',buildSettings={'CLANG_ENABLE_MODULES':'YES'},name=mode) for mode in ['Debug','Release']]
project_config_list=add('project-config-list','XCConfigurationList',buildConfigurations=project_configs,defaultConfigurationIsVisible=0,defaultConfigurationName='Release')
add('project','PBXProject',attributes={'LastSwiftUpdateCheck':'1600','LastUpgradeCheck':'1600','BuildIndependentTargetsInParallel':'YES','TargetAttributes':{t:{'CreatedOnToolsVersion':'16.0','SystemCapabilities':{'com.apple.Keychain':{'enabled':1}}} for t in targets}},buildConfigurationList=project_config_list,compatibilityVersion='Xcode 14.0',developmentRegion='zh-Hans',hasScannedForEncodings=0,knownRegions=['zh-Hans','en','Base'],mainGroup=main_group,productRefGroup=products_group,projectDirPath='',projectRoot='',targets=targets)
def openstep(value,level=0):
    indent='\t'*level
    if isinstance(value,dict): return '{\n'+''.join('\t'*(level+1)+openstep(str(k))+ ' = '+openstep(v,level+1)+';\n' for k,v in value.items())+indent+'}'
    if isinstance(value,list): return '(\n'+''.join('\t'*(level+1)+openstep(v,level+1)+',\n' for v in value)+indent+')'
    if isinstance(value,int): return str(value)
    if re.fullmatch(r'[A-Za-z0-9_./-]+',str(value)): return str(value)
    return json.dumps(str(value),ensure_ascii=False)
project=root/'RelativeClock.xcodeproj';project.mkdir(exist_ok=True)
write_if_changed(project/'project.pbxproj', '// !$*UTF8*$!\n'+openstep({'archiveVersion':1,'classes':{},'objectVersion':56,'objects':objects,'rootObject':project_id})+'\n')
scheme_dir=project/'xcshareddata/xcschemes';scheme_dir.mkdir(parents=True,exist_ok=True)
for platform in ['iOS','Mac']:
    name='RelativeClock'+platform;target=target_ids[(platform,'App')]
    ref=f'<BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="{target}" BuildableName="RelativeClock.app" BlueprintName="{name}" ReferencedContainer="container:RelativeClock.xcodeproj"/>'
    write_if_changed(scheme_dir/(name+'.xcscheme'), f'''<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion="1600" version="1.3"><BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES"><BuildActionEntries><BuildActionEntry buildForTesting="YES" buildForRunning="YES" buildForProfiling="YES" buildForArchiving="YES" buildForAnalyzing="YES">{ref}</BuildActionEntry></BuildActionEntries></BuildAction><LaunchAction buildConfiguration="Debug" selectedDebuggerIdentifier="Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.LLDB" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="NO" debugDocumentVersioning="YES" debugServiceExtension="internal" allowLocationSimulation="YES"><BuildableProductRunnable runnableDebuggingMode="0">{ref}</BuildableProductRunnable></LaunchAction><ProfileAction buildConfiguration="Release" shouldUseLaunchSchemeArgsEnv="YES" savedToolIdentifier="" useCustomWorkingDirectory="NO" debugDocumentVersioning="YES"><BuildableProductRunnable runnableDebuggingMode="0">{ref}</BuildableProductRunnable></ProfileAction><AnalyzeAction buildConfiguration="Debug"/><ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="YES"/></Scheme>''')
base={'CFBundleDevelopmentRegion':'zh_CN','CFBundleExecutable':'$(EXECUTABLE_NAME)','CFBundleIdentifier':'$(PRODUCT_BUNDLE_IDENTIFIER)','CFBundleInfoDictionaryVersion':'6.0','CFBundleName':'相对时钟小组件','CFBundleDisplayName':'相对时钟小组件','CFBundleShortVersionString':'$(MARKETING_VERSION)','CFBundleVersion':'$(CURRENT_PROJECT_VERSION)','ClockKeychainGroup':'$(AppIdentifierPrefix)$(SHARED_KEYCHAIN_SUFFIX)'}
app_info={**base,'CFBundlePackageType':'APPL','LSApplicationCategoryType':'public.app-category.productivity','NSHighResolutionCapable':True,'UILaunchScreen':{},'UISupportedInterfaceOrientations':['UIInterfaceOrientationPortrait'],'CFBundleURLTypes':[{'CFBundleURLName':'relativeclock.native','CFBundleURLSchemes':['relativeclock']}]}
widget_info={**base,'CFBundlePackageType':'XPC!','NSExtension':{'NSExtensionPointIdentifier':'com.apple.widgetkit-extension'}}
for name,value in [('App.plist',app_info),('Widget.plist',widget_info),('iOS.entitlements',{'keychain-access-groups':['$(AppIdentifierPrefix)$(SHARED_KEYCHAIN_SUFFIX)']}),('Mac.entitlements',{'com.apple.security.app-sandbox':True,'com.apple.security.network.client':True,'keychain-access-groups':['$(AppIdentifierPrefix)$(SHARED_KEYCHAIN_SUFFIX)']})]:
    write_if_changed(root/'Config'/name, plistlib.dumps(value,sort_keys=False))
print('Generated RelativeClock.xcodeproj with iOS/Mac companion apps and WidgetKit extensions.')
