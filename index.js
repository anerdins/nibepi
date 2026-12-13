/*MIT License

Copyright (c) 2019 Fredrik Anerdin

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
//const path = __dirname;
const nibepi_version = "1.2.2"
const Core = require(__dirname+'/lib/startCore')
const startCore = Core.startCoreF;
const startCoreS = Core.startCoreS;
const startNibeGW = Core.startNibeGW;
const stopCore = require(__dirname+'/lib/stopCore');
var log = require('./log');
// log() without crashing when config.log is not set yet
const logx = (message,level,kind) => {
    if(config===undefined || config.log===undefined) return;
    log(config.log.enable,message,config.log[level],kind);
}
var child = require('child_process');
const os = require('os').networkInterfaces();
const crypto = require('crypto')
const http = require('http');
const ha = require(__dirname+'/lib/ha');
let ts_cloud = Date.now();
var docker = false;
let exec = child.exec;
let spawn = child.spawn;
let model = "";
let rmu = {};
let firmware = "";
let register = [];
let mqtt_client;
let mqtt_subcribers = [];
let mqttData = {};
let mqttDiscoverySensors = [];
let red = false;
let config;
const regQueue = [];
const EventEmitter = require('events').EventEmitter
const nibeEmit = new EventEmitter();
const fs = require('fs');
const path = "/etc/nibepi"
if (!fs.existsSync(path)) {
    exec(`sudo mount -o remount,rw / && sudo mkdir ${path} && sudo chown ${process.env.USER}:${process.env.USER} ${path}`, function(error, stdout, stderr) {
        if(error) {
            exec(`mkdir ${path} && chown ${process.env.USER}:${process.env.USER} ${path}`, function(error, stdout, stderr) {
                if(error) {console.log('Error creating config directory')} else { console.log('Created config directory')}
            });
        } else {
            console.log(`Configuration directory created ${path}`);
        }
    });
}

function requireF(modulePath){ // force require
    try {
     return require(modulePath);
    }
    catch (e) {
        console.log('Config file not found, loading default.');
        let conf = require(__dirname+'/default.json')
        fs.writeFile(path+'/config.json', JSON.stringify(conf,null,2), function(err) {
            if(err) console.log(err)
        });
        return conf;
    }
}
function requireGraph(){ // force require
    const promise = new Promise((resolve,reject) => {
    try {
     resolve(require(path+'/graph.json'));
    }
    catch (e) {
        reject('No graphs to load.')
    }
});
return promise;
}
config = requireF(path+'/config.json');
sanitizeConfig(config);
var timer;
const saveGraph = (data) => {
    const promise = new Promise((resolve,reject) => {
    if(config.system===undefined || config.system.save_graph!==true) reject();
    if(data===undefined) reject(new Error('Cant save empty graph'));
        
    if(config.system===undefined) config.system = {};
    if(config.log===undefined) config.log = {};
            if(config.system.readonly===true) {
                exec('sudo mount -o remount,rw /', function(error, stdout, stderr) {
                    if(error) {
                        reject(new Error('Error saving graph, could not set RW mode'));
                    } else {
                        fs.writeFile(path+'/graph.json', JSON.stringify(data,null,2), function(err) {
                            if(err) reject(new Error('Error saving graph to disc, write error'));
                            logx("Graphs saved",'info',"Graph");
                            nibeEmit.emit('fault',{from:"Grafer",message:'Graferna är sparade till SD-kort'});
                            resolve('Graferna sparade till SD-kort')
                            exec('sudo mount -o remount,ro /', function(error, stdout, stderr) {
                                if(error) {
                                    nibeEmit.emit('fault',{from:"Grafer",message:'Kunde inte sätta läsbart läge på filsystemet.'});
                                    
                                    reject(new Error('Error setting read-only mode after saving graph'));
                                } else {
                                    console.log('Read only mode set.')
                                    resolve('Graferna är sparade till SD-kort och läsbart läge aktivt')
                                }
                            })
                            
                        }); 
                    }
                });
            } else {
                exec('sudo mount -o remount,rw /', function(error, stdout, stderr) {
                    if(error) {
                        logx("Could not open the system for write mode",'error',"Config");
                        reject(new Error('Error saving graph, could not set RW mode'));
                    } else {
                        fs.writeFile(path+'/graph.json', JSON.stringify(data,null,2), function(err) {
                            if(err) reject(new Error('Error saving graph to disc, write error'));
                            nibeEmit.emit('fault',{from:"Grafer",message:'Graferna är sparade till SD-kort'});
                            resolve('Graferna sparade till SD-kort')
                        }); 
                    }
                });
                
            }
        });
        return promise;
}
let startingMQTT = false;
function sanitizeConfig(conf) {
    // adjust_s1/adjust_s2 used to be stored as a raw MQTT Buffer, which JSON turns into an object.
    if(conf!==undefined && conf.home!==undefined) {
        for (const key of ['adjust_s1','adjust_s2']) {
            if(conf.home[key]!==undefined) {
                let value = ha.coerceNumber(conf.home[key]);
                conf.home[key] = (value===undefined) ? 0 : value;
            }
        }
    }
    return conf;
}
const updateConfig = (data) => {
    config = sanitizeConfig(data);
    if(config.update===undefined) config.update = {}
    if(config.update.version!==nibepi_version) {
        config.update.version = nibepi_version
    }
        handleMQTT(config.mqtt.enable,config.mqtt.host,config.mqtt.port,config.mqtt.user,config.mqtt.pass, (err,result) => {
            if(err) {
                return console.log(err);
            } else {

            }
        })
    
    nibeEmit.emit('config',config);
   
    let run = false;
    if(timer!==undefined && timer._idleTimeout>0) {
        clearTimeout(timer);
        run = true;
    } else {
        run = true;
    }
    if(run===true) {
        timer = setTimeout(() => {
            if(JSON.stringify(data).length>2) {
                if(config.system===undefined) config.system = {};
                if(config.log===undefined) config.log = {};
                if(config.system.readonly===true && docker===false) {
                    exec('sudo mount -o remount,rw /', function(error, stdout, stderr) {
                        if(error) {
                            logx("Could not open the system for write mode",'error',"Config");
                            return(false);
                        } else {
                            
                            fs.writeFile(path+'/config.json', JSON.stringify(data,null,2), function(err) {
                                if(err) return (false);
                                logx("Config file saved",'info',"Config");
                                nibeEmit.emit('fault',{from:"Inställningar",message:'Inställningarna är sparade till SD-kort'});
                                exec('sudo mount -o remount,ro /', function(error, stdout, stderr) {
                                    if(error) {
                                        nibeEmit.emit('fault',{from:"Inställningar",message:'Kunde inte sätta läsbart läge på filsystemet.'});
                                        logx("Could not set read-only mode.",'error',"Config");
                                        return(false);
                                    } else {
                                        console.log('Read only mode set.')

                                        return (true)
                                    }
                                })
                                
                            }); 
                        }
                    });
                } else {
                    if(docker===false) {
                        exec('sudo mount -o remount,rw /', function(error, stdout, stderr) {
                            if(error) {
                                logx(error,'error',"Config");
                                return(false);
                            } else {
                                fs.writeFile(path+'/config.json', JSON.stringify(data,null,2), function(err) {
                                    if(err) {
                                        logx(err,'error',"Config");
                                        return (false);
                                    }
                                    nibeEmit.emit('fault',{from:"Inställningar",message:'Inställningarna är sparade till SD-kort'});
                                    logx("Config file saved",'info',"Config");
                                    return (true)
                                }); 
                            }
                        });
                    } else if(docker===true) {
                        fs.writeFile(path+'/config.json', JSON.stringify(data,null,2), function(err) {
                            if(err) {
                                logx(err,'error',"Config");
                                return (false);
                            }
                            nibeEmit.emit('fault',{from:"Inställningar",message:'Inställningarna är sparade till SD-kort'});
                            logx("Config file saved",'info',"Config");
                            return (true)
                        }); 
                    }
                    
                    
                }
                
            }
        }, 5000);
    }
}

let core;
const resetCore = () => {
    model = "";
    register = [];
    firmware = "";
}
const initiateCore = (host,port,cb) => {
    if(config.log===undefined) config.log = {};
    if(docker===false) {
        if(config.system.readonly===true) {
            exec('sudo mount -o remount,ro /', function(error, stdout, stderr) {
                if(error) {
                    logx("Could not set read-only mode at startup.",'error',"Startup");
                    return(false);
                } else {
                    console.log('Read only mode set.')
                    return (true)
                }
            })
        } else {
            exec('sudo mount -o remount,rw /', function(error, stdout, stderr) {
                if(error) {
                    logx("Could not set write mode at startup.",'error',"Startup");
                    return(false);
                } else {
                    return (true)
                }
            })
        }
    }

if(config.connection!==undefined && config.connection.series!==undefined) {
    if(config.connection.series=="fSeries") {
        if(config.connection.enable=="serial") {
            startCore(port).then(result => {
                core = result;
                
                core.on('message', (m) => {
                    if(m.type=="data") {
                        let n = m.data;
                        announcment(m, (err,ready) => {
                            if(err) console.log(err);
                            if(ready===true) {
                                config.serial.port = port;
                                cb(null,result);
                            } else {
        
                            }
                        });
                        decodeRMU(n);
                        decodeMessage(n);
                    } else if(m.type=="fault") {
                        nibeEmit.emit('fault',m.data);
                    } else if(m.type=="ack") {
                        nibeEmit.emit("ACK_"+m.data.register,m.data.ack);
                    } else if(m.type=="log") {
                        if(config.log===undefined) {
                            config.log = {};
                            updateConfig(config);
                        }
                        log(config.log.enable,m.data,config.log[m.level],m.kind);
                    }
                  });
            });
        } else if(config.connection.enable=="nibegw") {
            startNibeGW(port).then(result => {
                core = result;
                
                core.on('message', (m) => {
                    if(m.type=="data") {
                        let n = m.data;
                        announcment(m, (err,ready) => {
                            if(err) console.log(err);
                            if(ready===true) {
                                config.serial.port = port;
                                cb(null,result);
                            } else {
        
                            }
                        });
                        decodeMessage(n);
                    } else if(m.type=="fault") {
                        nibeEmit.emit('fault',m.data);
                    } else if(m.type=="ack") {
                        nibeEmit.emit("ACK_"+m.data.register,m.data.ack);
                    } else if(m.type=="log") {
                        if(config.log===undefined) {
                            config.log = {};
                            updateConfig(config);
                        }
                        log(config.log.enable,m.data,config.log[m.level],m.kind);
                    }
                  });
            });
        }
        
    } else if(config.connection.series=="sSeries") {
                    startCoreS(host,port).then(result => {
                        core = result;
                        core.on('message', (m) => {
                            if(m.type=="started") {
                                let data = m.data;
                                if(config.tcp!==undefined && config.tcp.pump!==undefined) {
                                    let reg = require(modelFile(config.tcp.pump));
                                    if(reg!==undefined) {
                                        for (let i = 0; i < reg.length; i = i + 1) {
                                            let found = false;
                                            for (let j = 0; j < register.length; j = j + 1) {
                                                if(register[j].register===reg[i].register) {
                                                    found = true;
                                                }
                                            }
                                            if(found===false) {
                                                register.push(reg[i])
                                            }
                                        }
                                        if(regQueue.length===0) {
                                            for (var i = 0; i < config.registers.length; i++) {
                                                addRegular(config.registers[i]);
                                            }
                                        }
                                    }
                                    
                                }
                                
                                if(data===true) {
                                    cb(null,result);
                                }
                                // Process message
                            } else if(m.type=="data") {
                                let data = m.data;
                                decodeS(data);
                            } else if(m.type=="ack") {
                                nibeEmit.emit("ACK_"+m.data.register,m.data.ack);
                            } else if(m.type=="fault") {
                                nibeEmit.emit('fault',m.data);
                            } else if(m.type=="log") {
                                if(config.log===undefined) {
                                    config.log = {};
                                    updateConfig(config);
                                }
                                log(config.log.enable,m.data,config.log[m.level],m.kind);
                            }
                          });
                    });
    }
}
    
}


const modelFile = (name) => {
    let safe = ha.safeModelName(name);
    if(safe===undefined) throw new Error(`Invalid model name ${name}`);
    return `./models/${safe}.json`;
}
// ---- automatic alarm reset (default: alarm 251, "Komm.f. MODBUS")
const alarmState = {attempts:[]};
let alarmTimer;
let alarmLastStatus;
const alarmOptions = () => {
    let a = (config.system!==undefined && config.system.alarm_reset!==undefined) ? config.system.alarm_reset : {};
    return {
        enable: a.enable!==false,
        ids: (Array.isArray(a.ids) && a.ids.length!==0) ? a.ids : [251],
        maxPerHour: a.max_per_hour!==undefined ? Number(a.max_per_hour) : 10,
        minIntervalMs: (a.retry_s!==undefined ? Number(a.retry_s) : 120)*1000,
        pollMs: (a.poll_s!==undefined ? Number(a.poll_s) : 60)*1000,
    };
}
const publishAlarmStatus = (alarm,action) => {
    let status = {alarm:alarm,action:action,attempts_last_hour:alarmState.attempts.length};
    let key = JSON.stringify(status);
    if(key===alarmLastStatus) return;
    alarmLastStatus = key;
    status.timestamp = Date.now();
    if(config.mqtt!==undefined) publishMQTT(mqttTopic()+"alarm_reset",JSON.stringify(status),true);
    nibeEmit.emit('alarm_reset',status);
}
const checkAlarm = (source) => {
    if(register.findIndex(r => r.register == 45001)===-1) return;
    let opts = alarmOptions();
    if(opts.enable!==true) return;
    reqData(45001).then(result => {
        let alarm = (result!==undefined) ? result.raw_data : undefined;
        let decision = ha.alarmResetDecision(alarm,Date.now(),alarmState,opts);
        if(decision.reset===true) {
            console.log(`Resetting alarm ${alarm}.`);
            logx(`Alarm ${alarm} active (${source}), sending reset, attempt ${alarmState.attempts.length} in the last hour`,'info',"Alarm");
            setData(45171,1,(err) => {
                if(err) logx(`Alarm reset could not be sent: ${err}`,'error',"Alarm");
            },{priority:true});
            // Read the alarm again to see whether the reset worked.
            setTimeout(() => { checkAlarm('verify'); }, 30000);
        } else if(decision.reason==='limit') {
            logx(`Alarm ${alarm} still active, reset limit of ${opts.maxPerHour} per hour reached`,'error',"Alarm");
        }
        publishAlarmStatus(alarm,decision.reason);
    }).catch(err => {
        logx(`Alarm register could not be read (${source}): ${err}`,'debug',"Alarm");
    });
}
const startAlarmWatch = () => {
    if(alarmTimer!==undefined) return;
    alarmTimer = setInterval(() => { checkAlarm('poll'); },alarmOptions().pollMs);
    checkAlarm('start');
    startWritableRefresh();
}
// ---- writable registers for Home Assistant (mqtt.discovery_writable)
// Writable registers that are not polled are read one at a time in the background, so that their
// HA entities exist and show the pump's value without slowing down the normal polling.
let writableTimer;
let writableIndex = 0;
const startWritableRefresh = () => {
    if(writableTimer!==undefined) return;
    let interval = (config.mqtt!==undefined && config.mqtt.discovery_writable_interval_s!==undefined) ? Number(config.mqtt.discovery_writable_interval_s) : 10;
    if(!(interval>=2)) interval = 10;
    writableTimer = setInterval(() => {
        if(config.mqtt===undefined || config.mqtt.discovery!==true || !config.mqtt.discovery_writable) return;
        if(mqtt_client===undefined || mqtt_client.connected!==true) return;
        let list = register.filter(reg => ha.isWritableEntity(reg,config.mqtt.discovery_writable,config.mqtt.set_allowlist)
            && (config.registers===undefined || config.registers.findIndex(j => j == reg.register)===-1)
            && reg.register.charAt(0)!=="1");
        if(list.length===0) return;
        if(writableIndex>=list.length) writableIndex = 0;
        let reg = list[writableIndex];
        writableIndex++;
        reqData(reg.register).catch(err => {
            logx(`Writable register ${reg.register} could not be read: ${err}`,'debug',"MQTT");
        });
    },interval*1000);
}
const announcment = (msg,cb) => {
    const checkPump = (data,callback) => {
        let modelLength = data[4]+5;
        model = (Buffer.from(data).slice(8,modelLength).toString()).split(" ");
        firmware = (data[6]*256)+data[7];
        if(model[0]=="VVM" || model[0]=="SMO" || model[0]=="Tehowatti" || model[0]=="STAR") {
            model[0] = model[0]+model[1];
        }
        model = model[0].split("-");
        model = model[0];
        model = model.replace(",","");
        config.system.pump = model;
        config.system.firmware = firmware;
        callback(null);
        }
    if(model=="" && config.system.pump!==undefined && config.system.pump!=="" && config.system.firmware!==undefined && config.system.firmware!=="") {
        model = config.system.pump;
        firmware = config.system.firmware;
        try {
            let reg = require(modelFile(model));
            for (let i = 0; i < reg.length; i = i + 1) {
                let found = false;
                for (let j = 0; j < register.length; j = j + 1) {
                    if(register[j].register===reg[i].register) {
                        found = true;
                    }
                }
                if(found===false) {
                    register.push(reg[i])
                }
            }
            cb(null,true)
            startAlarmWatch();
            flushPendingWrites();
            console.log(`Nibe ${model} connected`);
            console.log(`Firmware ${firmware}`);
            console.log(`Register is set. Length: ${register.length}`)
            updateID(model,firmware);
        } catch(err) {
            //updateID(model,firmware);
            console.log(`Heatpump is not supported ${model}`)
        }
        
    } else if(msg.data[3]==109) {
        
        checkAlarm('announcement');
        
        //console.log(`Announcement message`);
        if(model=="") {
            checkPump(msg.data, function(err) { 
                if(err) throw err;
                let reg;
                try {
                    reg = require(modelFile(model));
                } catch(error) {
                    console.log(`Heatpump is not supported ${model}`);
                    return;
                }
                for (let i = 0; i < reg.length; i = i + 1) {
                    let found = false;
                    for (let j = 0; j < register.length; j = j + 1) {
                        if(register[j].register===reg[i].register) {
                            found = true;
                        }
                    }
                    if(found===false) {
                        register.push(reg[i])
                    }
                }
                cb(null,true)
                startAlarmWatch();
                flushPendingWrites();
                console.log(`${model} connected`);
                console.log(`Firmware ${firmware}`);
                console.log(`Register is set. Length: ${register.length}`)
            });
        } else {
            // Check if ping update to Anerdin cloud should occur
            if(Date.now()>(ts_cloud+(30*60000))) {
                ts_cloud = Date.now();
                updateID(model,firmware);
            }
        }
    } else if(msg.data[3]==98) {
        //log('info',msg.data)
        if(rmu['s'+((-24)+msg.data[2])]===undefined || rmu['s'+((-24)+msg.data[2])]===false) {
            rmu['s'+((-24)+msg.data[2])] = true;
            let reg = require(modelFile('RMU40_S'+((-24)+msg.data[2])));
            for (let i = 0; i < reg.length; i = i + 1) {
                if(msg.rmu===true) { reg[i].mode = "R"; }
                let found = false;
                for (let j = 0; j < register.length; j = j + 1) {
                    if(register[j].register===reg[i].register) {
                        found = true;
                    }
                }
                if(found===false) {
                    register.push(reg[i])
                }
            }
            if(msg.rmu===true) {
                console.log('RMU40 System '+((-24)+msg.data[2])+' connected (read-only mode)');
            } else {
                console.log('RMU40 System '+((-24)+msg.data[2])+' connected');
                // EMIT HERE
                nibeEmit.emit('rmu_ready','s'+((-24)+msg.data[2]));
            }
            console.log(`Register is set. Length: ${register.length}`)
            cb(null,false)

        }
    } else {
        cb(null,false)
    }
}
let getTimer = {};
// The pump answers "no value" (e.g. -32768) for a sensor it cannot read on this bus.
// Logged as an error once per register and hour, so a register that never shows up can be
// told apart from one the pump does not answer at all.
const sentinelLogged = {};
const noteSentinel = (address,value) => {
    const now = Date.now();
    if(sentinelLogged[address]!==undefined && now-sentinelLogged[address]<60*60*1000) {
        logx(`Register ${address}: no sensor value (${value})`,'debug',"Data");
        return;
    }
    sentinelLogged[address] = now;
    logx(`Register ${address}: pump reports no sensor value (${value}); value not published`,'error',"Data");
}

async function reqData (address) {
    async function getDataFseries(address) {
        const promise = new Promise((resolve,reject) => {
        let index = register.findIndex(index => index.register == address);
        if(index!==-1 || (address!==undefined && config.system.testmode===true && address!=="00000")) {
            getTimer[address] = setTimeout((address,index) => {
                getTimer[address] = setTimeout((address) => {
                    nibeEmit.removeAllListeners(address);
                    reject(new Error('No respond from register ('+address+')'));
                }, 30000, address);
                if(register[index]!==undefined || config.system.testmode===true) {
                    if(register[index]!==undefined) register[index].logset = false;
                    var data = [];
                    data[0] = 0xc0;
                    data[1] = 0x69;
                    data[2] = 0x02;
                    data[3] = (address & 0xFF);
                    data[4] = ((address >> 8) & 0xFF);
                    data[5] = Calc_CRC(data);
                    nibeEmit.removeAllListeners(address);
                    nibeEmit.once(address,(data) => {
                        clearTimeout(getTimer[data.register]);
                        resolve(data);
                    })
                    core.send({type:"reqData",data:data});
                } else {
                    reject(new Error('Register ('+address+') returned no data.'));
                }
                
            }, 7000, address,index);
            if((register[index]===undefined && config.system.testmode===true) || register[index].logset===undefined || register[index].logset===false) {
                var data = [];
                data[0] = 0xc0;
                data[1] = 0x69;
                data[2] = 0x02;
                data[3] = (address & 0xFF);
                data[4] = ((address >> 8) & 0xFF);
                data[5] = Calc_CRC(data);
                nibeEmit.once(address,(data) => {
                    clearTimeout(getTimer[data.register]);
                    resolve(data);
                })
                core.send({type:"reqData",data:data});
            } else {
                nibeEmit.once(address,(data) => {
                    clearTimeout(getTimer[data.register]);
                    resolve(data);
                })
            }
        } else {
            reject(new Error('Register ('+address+') not in database'));
        }
        });
        return promise;
    }
    async function getDataSseries(address) {
        const promise = new Promise((resolve,reject) => {
            let index = register.findIndex(index => index.register == address);
            if(index!==-1 || (address!==undefined && config.system.testmode===true && address!=="00000")) {
                getTimer[address] = setTimeout((address) => {
                    nibeEmit.removeAllListeners(address);
                    reject(new Error('No respond from register ('+address+')'));
                }, 30000, address);
                nibeEmit.once(address,(data) => {
                    resolve(data);
                    clearTimeout(getTimer[data.register]);
                });
                core.send({type:"reqData",data:address});
            } else {
                reject(new Error('Register ('+address+') not in database'));
            }
            
        });
        return promise;
    }
    const promise = new Promise((resolve,reject) => {
        if(core!==undefined && core.connected!==undefined && core.connected===true) {
            if(config.connection===undefined || config.connection.series===undefined) return reject(new Error('Configuration is invalid'));
            if(config.connection.series=="fSeries") {
                if(model.length!==0) {
                    getDataFseries(address).then(result => {
                        resolve(result)
                    }).catch((err => {
                        reject(err)
                    }));
                } else {
                    reject(new Error('Heatpump is not ready yet.'))
                }
            } else if(config.connection.series=="sSeries") {
                getDataSseries(address).then(result => {
                    resolve(result)
                }).catch((error => {
                    reject(error)
                })).catch(err => {
                    reject(err)
                });
            }
            
        } else {
            reject(new Error('Core is not started.'))
        }
    });
    return promise;
    
}


// Writes that arrive before the model's register list is loaded (Node-RED flows start a
// moment before the pump answers) are kept and sent once the list is there.
const pendingWrites = new Map();
const PENDING_MAX = 200;
const PENDING_MAX_AGE_MS = 5*60*1000;
const flushPendingWrites = () => {
    if(pendingWrites.size===0) return;
    const now = Date.now();
    const items = [...pendingWrites.values()];
    pendingWrites.clear();
    logx(`Sending ${items.length} write(s) queued before the register list was loaded`,'info',"Data");
    for (const w of items) {
        if(now-w.time>PENDING_MAX_AGE_MS) {
            logx(`Register ${w.address}: queued write too old, dropped`,'error',"Data");
            w.cb('Queued write too old');
            continue;
        }
        setData(w.address,w.value,w.cb,w.opts);
    }
}
const setData = (address,value,cb=()=>{},opts={}) => {
    console.log(`Setting data in register ${address}: ${value}`)
    if((register===undefined || register.length===0) && String(address).charAt(0)!=="1") {
        // Same register written twice before the list is loaded: the newer value wins.
        if(pendingWrites.size<PENDING_MAX || pendingWrites.has(String(address))) {
            const old = pendingWrites.get(String(address));
            if(old!==undefined) old.cb('Replaced by a newer write');
            pendingWrites.set(String(address),{address:address,value:value,cb:cb,opts:opts,time:Date.now()});
            console.log(`Register list not loaded yet, write to ${address} queued`);
        } else {
            cb('Too many writes queued before the register list was loaded');
        }
        return;
    }
    var output = setDataValue({register:address,value:value})
    if(output===-1) {
        let err = ('Register dont exist')
        return cb(err);
    } else if(output===-2) {
        let err = ('Register not writeable');
        return cb(err);
    }
    if(output===undefined) return;
    const send = (attempt) => {
        if(core!==undefined && core.connected!==undefined && core.connected===true) {
            nibeEmit.once("ACK_"+address,(result) => {
                cb(null,result);
            })
            if(address.toString().charAt(0)=="1") {
                core.send({type:"rmuSet",data:output});
            } else {
                core.send({type:"setData",data:output,priority:opts.priority===true});
                reqData(address).catch(console.log)
            }
        } else if(attempt<3) {
            setTimeout(() => { send(attempt+1); }, 5000);
        } else {
            let err = 'Core not connected, value not sent';
            logx(`Register ${address}: ${err}`,'error',"Data");
            return cb(err);
        }
    }
    send(0);
}
function getData(address) {
    var item = register.find(item => item.register == address);
    if(item!==undefined || config.system.testmode===true) {
        if(config.connection.enable!==undefined && (config.connection.enable=="serial" || config.connection.enable=="nibegw")) {
            var data = [];
            data[0] = 0xc0;
            data[1] = 0x69;
            data[2] = 0x02;
            data[3] = (address & 0xFF);
            data[4] = ((address >> 8) & 0xFF);
            data[5] = Calc_CRC(data);
            return(data);
        } else if(config.connection.enable!==undefined && config.connection.enable=="tcp") {
            return(address);
        }
            
    } else {
        console.log('Register('+address+') not in database');
        return;
    }
}
function setDataValue(incoming) {
    var item = register.find(item => item.register == incoming.register);
    if(item!==undefined) {
    var data = [];
    var rmu = {data:[],address:incoming.register,ackback:[]};
        if(item.mode=="R/W") {
            var min = Number(item.min);
            var max = Number(item.max);
            var corruptData;
            incoming.value = incoming.value*item.factor;
            if(min!==undefined && max!==undefined) {
                if(min!==0 || max!==0) {
                    if(incoming.value>max) {
                        incoming.value = max
                        corruptData = true;
                        nibeEmit.emit('fault',{from:"Skicka värde",message:'Data ('+incoming.value/item.factor+') utanför giltigt värde som får skickas.'});
                        logx('Data ('+incoming.value/item.factor+') out of range, to register '+incoming.register,'error',"Data");
                    } else if(incoming.value<min) {
                        incoming.value = min;
                        corruptData = true;
                        nibeEmit.emit('fault',{from:"Skicka värde",message:'Data ('+incoming.value/item.factor+') utanför giltigt värde som får skickas.'});
                        logx('Data ('+incoming.value/item.factor+') out of range, to register '+incoming.register,'error',"Data");
                    }
                }
            }
            if(config.connection.enable!==undefined && (config.connection.enable=="serial" || config.connection.enable=="nibegw")) {
                if(item.register.charAt(0)=="1") {
                    let len = 0x03;
                    if(item.size=="s8" || item.size=="u8") {
                        len = 0x02;
                    }
                    rmu.data[0] = 0xc0;
                    rmu.data[1] = 0x60;
                    rmu.data[2] = len;
                    rmu.data[3] = Number(item.register.charAt(3));
                    if(item.size=="s8" || item.size=="u8") {
                        rmu.data[4] = (incoming.value & 0xFF);
                        rmu.data[5] = Calc_CRC(rmu.data);
                    } else {
                        let value = incoming.value;
                        if(value>=32768) { value = value-7 } else { value = value+7 }
                        rmu.data[4] = (value & 0xFF);
                        rmu.data[5] = ((value >> 8) & 0xFF);
                        rmu.data[6] = Calc_CRC(rmu.data);
                    } 
                    rmu.ackback[0] = 92;
                    rmu.ackback[1] = 0;
                    rmu.ackback[2] = (Number(item.register.charAt(2))+25);
                    rmu.ackback[3] = 96;
                    rmu.ackback[4] = 6;
                    rmu.ackback[5] = (incoming.register & 0xFF);
                    rmu.ackback[6] = ((incoming.register >> 8) & 0xFF);
                    rmu.ackback[7] = (incoming.value & 0xFF);
                    rmu.ackback[8] = ((incoming.value >> 8) & 0xFF);
                    rmu.ackback[9] = ((incoming.value >> 16) & 0xFF);
                    rmu.ackback[10] = ((incoming.value >> 24) & 0xFF);
                    rmu.ackback[11] = Calc_CRC(rmu.ackback);
                } else {
                    data[0] = 0xc0;
                    data[1] = 0x6b;
                    data[2] = 0x06;
                    data[3] = (incoming.register & 0xFF);
                    data[4] = ((incoming.register >> 8) & 0xFF);
                    data[5] = (incoming.value & 0xFF);
                    data[6] = ((incoming.value >> 8) & 0xFF);
                    data[7] = ((incoming.value >> 16) & 0xFF);
                    data[8] = ((incoming.value >> 24) & 0xFF);
                    data[9] = Calc_CRC(data);
                }
                if(corruptData===undefined) {
                    logx(`Sending data: ${incoming.register}, ${incoming.value}, ${JSON.stringify(data)}`,'info',"Data");
                    if(data.length===0) {
                        return rmu;
                    } else {
                        return data;
                    }
                }
            } else if(config.connection.enable!==undefined && config.connection.enable=="tcp") {
                if(corruptData===undefined) {
                    item.data = incoming.value;
                    logx(`Sending data: ${incoming.register}, ${incoming.value}`,'info',"Data");
                    return item;
                }
            }
        } else {
            nibeEmit.emit('fault',{from:"Skicka värde",message:'Register('+incoming.register+') går ej att skriva till.'});
            logx('Register('+incoming.register+') not allowed write access','error',"Data");
            return -2;
        }
    } else {
        nibeEmit.emit('fault',{from:"Skicka värde",message:'Register('+incoming.register+') finns ej i databasen.'});
        logx('Register('+incoming.register+') not in database','error',"Data");
        return -1;
    }
}
function Calc_CRC(data) {
    var calc_checksum = 0;
    for (var i = 0; i < (data[2] + 5); i++)
        calc_checksum ^= data[i];
    return calc_checksum;
}
const addRegister = (address,logset=false) => {
    if(register.length!==0)  {
        let index = register.findIndex(index => index.register == address);
        if(index===-1 && config.system.testmode!==true) {
            return;
        };
        if(config.registers===undefined) {
            config.registers = [];
            updateConfig(config)
        }
        if(register[index]!==undefined) register[index].logset = logset;
        let confIndex = config.registers.findIndex(confIndex => confIndex == address);
        if(confIndex===-1) {
            logx(`Adding register ${address}`,'info',"Register");
            config.registers.push(address);
            if(logset===false) {
                addRegular(address);
            }
            updateConfig(config)
        }
    }
    }
function removeRegister(address) {
    if(register!==[] && register.length>1)  {
    let index = register.findIndex(index => index.register == address);
    if(index===-1 && config.system.testmode!==true) {
        return;
    };
    if(config.registers===undefined) {
        config.registers = [];
        updateConfig(config)
    }
    let confIndex = config.registers.findIndex(confIndex => confIndex == address);
    if(confIndex!==-1) {
        config.registers.splice(confIndex,1);
        removeMQTTdiscovery(register[index]);
        updateConfig(config)
        removeRegular(address);
    }
  }
}
const decodeRMU = (buf) => {
    if((buf[2]==0x19 || buf[2]==0x1A || buf[2]==0x1B || buf[2]==0x1C) && buf[3]===98) {
        let data = [];
        let bitData = buf[21];
        let r = {};
        if(bitData>=128) { bitData = bitData-128; } else {  }
        if(bitData>=64) { bitData = bitData-64; }
        if(bitData>=32) { bitData = bitData-32; r[47393] = 1;} else { r[47393] = 0; } // Inside S2 activated
        if(bitData>=16) { bitData = bitData-16; r[47394] = 1;} else { r[47394] = 0; } // Inside S1 activated
        if(bitData>=8) { bitData = bitData-8; }
        if(bitData>=4) { bitData = bitData-4; }
        if(bitData>=2) { bitData = bitData-2; }
        if(bitData>=1) { bitData = bitData-1; }
        if(r[47394]===1) { r[47398] = buf[9]+50 } else { r[47011] = buf[9] };
        if(r[47393]===1) { r[47397] = buf[10]+50 } else { r[47010] = buf[10] };

        r[40004] = (buf[6] & 0xFF) << 8 | (buf[5] & 0xFF);
        if(r[40004]>=32768) { r[40004] = r[40004]+5 } else { r[40004] = r[40004]-5 }
        r[40013] = ((buf[8] & 0xFF) << 8 | (buf[7] & 0xFF))-5;
        r[40058] = ((buf[14] & 0xFF) << 8 | (buf[13] & 0xFF))-5;
        data[0] = 92;
        data[1] = 0;
        data[2] = buf[2];
        data[3] = buf[3];
        data[4] = data.length;
        data[5] = (40004 & 0xFF);
        data[6] = ((40004 >> 8) & 0xFF);
        data[7] = (r[40004] & 0xFF);
        data[8] = ((r[40004] >> 8) & 0xFF);
        data[9] = (40013 & 0xFF);
        data[10] = ((40013 >> 8) & 0xFF);
        data[11] = (r[40013] & 0xFF);
        data[12] = ((r[40013] >> 8) & 0xFF);
        data[13] = (40058-buf[2] & 0xFF);
        data[14] = ((40058-buf[2] >> 8) & 0xFF);
        data[15] = (r[40058] & 0xFF);
        data[16] = ((r[40058] >> 8) & 0xFF);
        if(r[47394]===1) { data[17] = (47398 & 0xFF); } else { data[17] = (47011 & 0xFF); }
        if(r[47394]===1) { data[18] = ((47398 >> 8) & 0xFF); } else { data[18] = ((47011 >> 8) & 0xFF); }
        if(r[47394]===1) { data[19] = r[47398]; } else { data[19] = r[47011]; }
        data[20] = 0;
        if(r[47393]===1) { data[21] = (47397 & 0xFF); } else { data[21] = (47010 & 0xFF); }
        if(r[47393]===1) { data[22] = ((47397 >> 8) & 0xFF); } else { data[22] = ((47010 >> 8) & 0xFF); }
        if(r[47393]===1) { data[23] = r[47397]; } else { data[23] = r[47010]; }
        data[24] = 0;
        data[25] = (47394 & 0xFF);
        data[26] = ((47394 >> 8) & 0xFF);
        data[27] = r[47394];
        data[28] = 0;
        data[29] = (47393 & 0xFF);
        data[30] = ((47393 >> 8) & 0xFF);
        data[31] = r[47393];
        data[32] = 0;
        data[33] = (10001 & 0xFF);
        data[34] = ((10001 >> 8) & 0xFF);
        data[35] = buf[24];
        data[36] = 0;
        let fan_address = Number(`10${buf[2]-25}10`);
        data[37] = (fan_address & 0xFF);
        data[38] = ((fan_address >> 8) & 0xFF);
        data[39] = buf[18];
        data[40] = 0;
        let hw_address = Number(`10${buf[2]-25}20`);
        data[41] = (hw_address & 0xFF);
        data[42] = ((hw_address >> 8) & 0xFF);
        data[43] = buf[15];
        data[44] = 0;
        data[45] = (10011 & 0xFF);
        data[46] = ((10011 >> 8) & 0xFF);
        if(buf[18]===0) { data[47] = 0; } else { data[47] = buf[26]; }
        data[48] = 0;
        data[49] = (10012 & 0xFF);
        data[50] = ((10012 >> 8) & 0xFF);
        if(buf[18]===0) { data[51] = 0; } else { data[51] = buf[27]; }
        data[52] = 0;
        data[53] = (10021 & 0xFF);
        data[54] = ((10021 >> 8) & 0xFF);
        data[55] = buf[16];
        data[56] = 0;
        data[57] = (10022 & 0xFF);
        data[58] = ((10022 >> 8) & 0xFF);
        data[59] = buf[17];
        data[60] = 0;
        data[4] = data.length;
        decodeMessage(data);
        /*
        if(i===26) address = 10011; 
        if(i===27) address = 10012;*/
    }
}
const addRegular = (address) => {
    if(core!==undefined && core.connected!==undefined && core.connected===true) {
    let regIndex = register.findIndex(regIndex => regIndex.register == address);
    if(register[regIndex]===undefined) return;
    if(register[regIndex]===-1 || (register[regIndex].logset!==undefined && register[regIndex].logset===true)) return;
    let index = regQueue.findIndex(index => index == getData(address));
    if(index===-1) {
        if(address.toString().charAt(0)=="1") {
            logx(`RMU register not added to regular list, Register: ${address}`,'debug',"Register");
        } else {
            // Req data change
            reqData(address).catch(console.log)
            regQueue.push(getData(address));
            logx(`Regular register added (${address})`,'info',"Register");
            core.send({type:"regRegister",data:regQueue});
        }
        
        //
        
    }
} else {
    setTimeout((data) => {
        addRegular(data)
    }, 10000, address);
}
}
const removeRegular = (address) => {
    var stringed = getData(address).toString();
    if(core!==undefined && core.connected!==undefined && core.connected===true) {
    for (i = 0; i < regQueue.length; i = i + 1) {
        let value = regQueue[i].toString();
        if(stringed===value) {
            regQueue.splice(i,1)
            logx(`Regular register removed (${address})`,'info',"Register");
            core.send({type:"regRegister",data:regQueue});
        }
    }
} else {
    setTimeout((data) => {
        removeRegular(data);
    }, 10000, address);
}
}

async function decodeS(data) {
    if(register.length===0) return;
    let address = data.register;
    data = data.data;
    let timeNow = Date.now();
    var index = register.findIndex(index => index.register == address);
    if (index!==-1) {
        data = ha.toSigned(register[index].size,data);
        if(ha.isSentinel(register[index].size,data)) {
            noteSentinel(address,data);
            return;
        }
        data = data / register[index].factor;
        let corruptData = false;
        let min = Number(register[index].min);
        let max = Number(register[index].max);
        if (min !== undefined && max !== undefined) {
            if (min !== 0 || max !== 0) {
                if ((data > max / register[index].factor) || (data < min / register[index].factor)) {
                    nibeEmit.emit('fault',{from:"Datahantering",message:'Korrupt värde från register '+address+", Värde: "+data+register[index].unit});
                    logx(register[index].register+", "+register[index].titel+": "+register[index].data+" "+register[index].unit,'error',"CORRUPT");
                    corruptData = true;
                }
            }
        }
        if(corruptData===false) {
            register[index].data = data;
            register[index].raw_data = data;
            register[index].timestamp = timeNow;
            nibeEmit.emit('data',register[index]);
            nibeEmit.emit(address,register[index]);
            addMQTTdiscovery(register[index]);
            publishMQTT(config.mqtt.topic+address+"/json",JSON.stringify(register[index]))
            publishMQTT(config.mqtt.topic+address+"/raw",register[index].raw_data)
            publishMQTT(config.mqtt.topic+address,register[index].data,true)
            logx(JSON.stringify(register[index]),'debug',"Data");
            logx(register[index].register+", "+register[index].titel+": "+register[index].data+" "+register[index].unit,'info',"Data");
        }
    } else if((config.system.testmode===true && address!=="00000")) {
        let output = {
            register:address,
            data:data,
            raw_data:data,
            factor:1,
            unit:"",
            size:"",
            titel:"Unknown register "+address,
            info:"",
            mode:"R",
            min:0,
            max:0,
            timestamp:timeNow
        }
        logx(JSON.stringify(output),'debug',"Data");
        nibeEmit.emit('data',output);
        nibeEmit.emit(address,output);
    }
}
const decodeMessage = (buf) => {
    
    
    if(register.length===0) return;
    if(buf[3]!==104 && buf[3]!==106 && buf[3]!==98 && buf[3]!==96) return;
    var data;
    let timeNow = Date.now();
    for (i = 5; i < buf.length-3; i = i + 1) {
        var address = (buf[i + 1] * 256 + buf[i]);
        var index = register.findIndex(index => index.register == address);
        if (index!==-1) {
            if (buf[3]===104 || buf[3]===98 || buf[3]===96) {
                addRegister(address,true)
            } else {
                if(register[index].logset===true) {
                    removeRegular(address);
                }
            } 
            //log('info',`Register: ${register[index].register} found at index ${index}, ${JSON.stringify(register[index])}`)
            if (register[index].size == "s32") {
                if (buf[3]===104) {
                    data = buf[i + 2] | buf[i + 3]<<8 | buf[i + 6] <<16 | buf[i + 7] <<24;
                    
                    i = i + 7;
                }
                else {
                    data = buf[i + 4] | buf[i + 5] <<8 | buf[i + 2] <<16 | buf[i + 3] <<24;
                    //data = buf[i + 2] | buf[i + 3] <<8 | buf[i + 4] <<16 | buf[i + 5] <<24;
                    
                    i = i + 5;
                }
            }
            else if (register[index].size == "s16") {
                data = (buf[i + 3] & 0xFF) << 8 | (buf[i + 2] & 0xFF);
                
                i = i + 3;
                if (data >= 32768) {
                    data = data - 65536;
                }          
            }
            else if (register[index].size == "s8") {
                data = (buf[i + 3] & 0xFF) << 8 | (buf[i + 2] & 0xFF);
                
                i = i + 3;
            }
            else if (register[index].size == "u32") {
                if (buf[3]===104) {
                    data = buf[i + 2] | buf[i + 3]<<8 | buf[i + 6] <<16 | buf[i + 7] <<24;
                    data = data>>>0;
                    
                    i = i + 7;
                }
                else {
                    data = (buf[i + 4] & 0xFF) | (buf[i + 5] & 0xFF) << 8 | (buf[i + 2] & 0xFF) << 16 | (buf[i + 3] & 0xFF) << 24;
                    //data = (buf[i + 2] & 0xFF) | (buf[i + 3] & 0xFF) << 8 | (buf[i + 4] & 0xFF) << 16 | (buf[i + 5] & 0xFF) << 24;
                    //data = (buf[i + 2] & 0xFF) << 16 | (buf[i + 3] & 0xFF) << 24 | (buf[i + 4] & 0xFF) | (buf[i + 5] & 0xFF) << 8; Old way
                    data = data>>>0;
                    
                    i = i + 5;
                }
            }
            else if (register[index].size == "u16") {
                data = (buf[i + 3] & 0xFF) << 8 | (buf[i + 2] & 0xFF);
                
                i = i + 3;
            }
            else if (register[index].size == "u8") {
                    data = (buf[i + 3] & 0xFF) << 8 | (buf[i + 2] & 0xFF);
                    
                    i = i + 3;
            }
            else {
                i = i + 3;
            }
            data = ha.toSigned(register[index].size,data);
            if(ha.isSentinel(register[index].size,data)) {
                noteSentinel(address,data);
                address = undefined;
                continue;
            }
            data = data / register[index].factor;
            var map = register[index].map;
            var valueMap;
            if (map !== undefined) {
                for (y = 0; y < map.length; y = y + 1) {
                    var mapValue = Object.values(map[y]);
                    if (Number(Object.keys(map[y])) == data) {
                        valueMap = mapValue[0];
                        
                    }
                }
            }
            let corruptData = false;
            let min = Number(register[index].min);
            let max = Number(register[index].max);
            if (min !== undefined && max !== undefined) {
                if (min !== 0 || max !== 0) {
                    if ((data > max / register[index].factor) || (data < min / register[index].factor)) {
                        nibeEmit.emit('fault',{from:"Datahantering",message:'Korrupt värde från register '+address+", Värde: "+data+register[index].unit});
                        logx(register[index].register+", "+register[index].titel+": "+register[index].data+" "+register[index].unit,'error',"CORRUPT");
                        corruptData = true;
                    }
                }
            }
            if(corruptData===false) {
                if(valueMap!==undefined) {
                    register[index].data = valueMap;
                    valueMap = undefined;
                } else {
                register[index].data = data;
                }
                register[index].raw_data = data;
                register[index].timestamp = timeNow;
                nibeEmit.emit('data',register[index]);
                
                nibeEmit.emit(address,register[index]);
                addMQTTdiscovery(register[index]);
                publishMQTT(config.mqtt.topic+address+"/json",JSON.stringify(register[index]))
                publishMQTT(config.mqtt.topic+address+"/raw",register[index].raw_data)
                publishMQTT(config.mqtt.topic+address,register[index].data,true)
                logx(JSON.stringify(register[index]),'debug',"Data");
                logx(register[index].register+", "+register[index].titel+": "+register[index].data+" "+register[index].unit,'info',"Data");
            }
            address = undefined;
        } else {
            i = i + 3;
        }
    }
    
    if(regQueue.length===0 && buf[3]===104) {
        for (var i = 0; i < config.registers.length; i++) {
            addRegular(config.registers[i]);
        }
    }
}
const getConfig = () => {
    //nibeEmit.emit('config',config);
    return config;
}
const refreshConfig = () => {
    nibeEmit.emit('config',config);
    return config;
}

const getRegister = () => {
    return register;
}
const mqttTopic = () => ha.normaliseTopic(config!==undefined && config.mqtt!==undefined ? config.mqtt.topic : undefined);
// Stable id of this NibePi for Home Assistant (same value as the old cloud id).
const getSystemId = () => {
    if(config.system===undefined) config.system = {};
    if(config.system.id!==undefined && config.system.id!==0 && config.system.id!=="") return String(config.system.id);
    let dev;
    if(os['wlan0']!==undefined) { dev = 'wlan0'; }
    else if(os['eth0']!==undefined) { dev = 'eth0'; }
    else { dev = Object.keys(os).find(k => k!=='lo' && os[k][0]!==undefined && os[k][0].mac!=='00:00:00:00:00:00'); }
    if(dev===undefined) return undefined;
    let id = ha.systemIdFromMac(os[dev][0].mac);
    config.system.id = id;
    return id;
}
function startMQTT(host,port,user,pass) {
    return new Promise(function(resolve, reject) {
    const mqtt = require('mqtt');
    // Never keep a second client alive: two clients mean every command runs twice.
    if(mqtt_client!==undefined) {
        try { mqtt_client.end(true); } catch(e) {}
        mqtt_client = undefined;
    }
    const topic = mqttTopic();
    var mqtt_Options = {
        port: port,
        keepalive: 60,
        clientId: 'nibe_' + Math.random().toString(16).substr(2, 8),
        protocolId: 'MQTT',
        clean: true,
        reconnectPeriod: 5000,
        connectTimeout: 30 * 1000,
        will: { topic: topic+'status', payload: 'offline', qos: 1, retain: true }
    };
    if(user!==undefined && user!=="") mqtt_Options.username = user;
    if(pass!==undefined && pass!=="") mqtt_Options.password = pass;
    const client = mqtt.connect('mqtt://' + host, mqtt_Options);
    mqtt_client = client;
    client.on('connect', function () {
        nibeEmit.emit('fault',{from:"MQTT",message:'MQTT Brokern är ansluten'});
        console.log("MQTT Broker is connected.")
        client.publish(topic+'status','online',{qos:1,retain:true});
        client.subscribe(topic+'#');
        client.subscribe('homeassistant/status');
        for (const arr of mqtt_subcribers) client.subscribe(arr);
        // Discovery again after every (re)connect: the broker may have lost its retained messages.
        republishDiscovery();
        resolve(client);
    });
    client.on('message', onMQTTMessage);
    client.on('close',function(){
        if (client.reconnecting === false) {
            nibeEmit.emit('fault',{from:"MQTT",message:'MQTT Brokern är frånkopplad'});
        }
        console.log("MQTT Broker is disconnected")
    });
    client.on('error',function(error){
        nibeEmit.emit('fault',{from:"MQTT",message:'Kunde inte ansluta till MQTT Brokern'});
        console.log("Could not connect to MQTT broker")
        reject(error);
    });
})
}
function onMQTTMessage(topic, message, packet) {
    if(config===undefined || config.mqtt===undefined) return;
    if(topic==='homeassistant/status') {
        if(message.toString()==='online') republishDiscovery();
        return;
    }
    let base = mqttTopic();
    let subscribed = false;
    for (const arr of mqtt_subcribers) {
        if(topic===arr) {
            subscribed = true;
            let value = ha.parseNumberPayload(message);
            if(value===undefined) {
                logx(`Ignoring non-numeric value "${message.toString()}" from ${topic}`,'debug',"MQTT");
                continue;
            }
            let save = topic.replace(/\//g,"_");
            if(mqttData[save]===undefined) mqttData[save] = {};
            mqttData[save].data = value;
            mqttData[save].raw_data = value;
            mqttData[save].register = save;
            mqttData[save].timestamp = Date.now();
            nibeEmit.emit('mqttData',mqttData[save]);
        }
    }
    if(subscribed===true || !topic.startsWith(base)) return;
    let parts = topic.slice(base.length).split('/');
    let retained = (packet!==undefined && packet.retain===true);
    if(!ha.isCommandAllowed(parts,retained,config.mqtt.set_allowlist)) {
        logx(`Ignored MQTT command on ${topic}${retained ? ' (retained message)' : ' (register not in set_allowlist)'}`,'info',"MQTT");
        return;
    }
    if(parts[0]=="adjust_s1" || parts[0]=="adjust_s2") {
        let key = parts[0];
        if(parts.includes('set')) {
            let value = ha.parseNumberPayload(message);
            if(value!==undefined && config.home!==undefined) {
                config.home[key] = value;
                updateConfig(config);
                publishMQTT(base+key,config.home[key]);
            }
        } else if(parts.includes('get')) {
            if(config.home!==undefined && config.home[key]!==undefined) publishMQTT(base+key,config.home[key]);
        }
    } else if(parts.includes('set')) {
        let value = ha.parseNumberPayload(message);
        if(value===undefined) {
            logx(`Ignored non-numeric value "${message.toString()}" for register ${parts[0]}`,'error',"MQTT");
            return;
        }
        setData(parts[0],value,(err,result) => {
            if(err) return console.log(err);
        });
    } else if(parts.includes('get')) {
        reqData(parts[0]).catch(console.log);
    } else if(parts.includes('add')) {
        addRegister(parts[0])
    } else if(parts.includes('remove')) {
        removeRegister(parts[0])
    }
}
let dupCache = { list: null, set: new Set() };
const registerDuplicates = () => {
    if(dupCache.list!==register || dupCache.size!==register.length) dupCache = { list: register, size: register.length, set: ha.duplicateTitles(register) };
    return dupCache.set;
};
const discoveryOptions = () => ({
    topic: mqttTopic(),
    systemId: getSystemId(),
    model: (model!=="" ? model : (config.system!==undefined ? config.system.pump : undefined)),
    firmware: (firmware!=="" ? firmware : (config.system!==undefined ? config.system.firmware : undefined)),
    version: nibepi_version,
    duplicates: registerDuplicates(),
});
async function addMQTTdiscovery(data) {
    if(config.mqtt===undefined) {
        config.mqtt = {};
        updateConfig(config);
    }
    if(config.mqtt.discovery===true) {
        let key = String(data.register);
        if(mqttDiscoverySensors.includes(key)) return;
        let polled = (config.registers!==undefined && config.registers.findIndex(j => j == data.register)!==-1);
        if(polled===false && !ha.isWritableEntity(data,config.mqtt.discovery_writable,config.mqtt.set_allowlist)) return;
        let opts = discoveryOptions();
        if(opts.systemId===undefined) return;
        mqttDiscoverySensors.push(key);
        let writable = ha.isWritableEntity(data,config.mqtt.discovery_writable,config.mqtt.set_allowlist);
        let entity = ha.discoveryEntity(data,opts,writable);
        // Remove the entity of older versions (topic without node id, no unique_id) and the entity
        // of this register on another platform (sensor <-> number/switch/select) first.
        let clear = [ha.legacyDiscoveryTopic(data)];
        for (const component of ha.COMPONENTS) {
            if(component!==entity.component) clear.push(ha.discoveryTopic(opts.systemId,data,component));
        }
        Promise.all(clear.map(t => publishMQTTpromise(t,'',true))).then(() => {
            return publishMQTTpromise(ha.discoveryTopic(opts.systemId,data,entity.component),JSON.stringify(entity.payload),true);
        }).then(() => {
            logx(`Adding MQTT Discovery object, register ${data.register}`,'info',"MQTT");
        }).catch(() => {
            let i = mqttDiscoverySensors.indexOf(key);
            if(i!==-1) mqttDiscoverySensors.splice(i,1);
        });
    } else {
        removeMQTTdiscovery(data);
    }
}
async function removeMQTTdiscovery(data) {
    let key = String(data.register);
    let i = mqttDiscoverySensors.indexOf(key);
    if(i===-1) return;
    let systemId = getSystemId();
    if(systemId===undefined) return;
    Promise.all(ha.COMPONENTS.map(c => publishMQTTpromise(ha.discoveryTopic(systemId,data,c),'',true))).then(() => {
        let i = mqttDiscoverySensors.indexOf(key);
        if(i!==-1) mqttDiscoverySensors.splice(i,1);
        logx(`Removed MQTT Discovery object, register ${data.register}`,'info',"MQTT");
    }).catch(() => {});
}
const republishDiscovery = () => {
    if(config===undefined || config.mqtt===undefined || config.mqtt.discovery!==true) return;
    mqttDiscoverySensors = [];
    for (const reg of register) {
        if(reg.data!==undefined) addMQTTdiscovery(reg);
    }
}
const handleMQTT = (on,host,port,user,pass,cb) => {
    if(on===undefined || on=="" || on=="false" || on===false) {
        startingMQTT = false;
        if(mqtt_client!==undefined) {
            mqtt_client.end();
            mqtt_client = undefined;
            console.log('Terminated MQTT session, shutdown');
        }
        return cb(null,false)
    };
    if(host===undefined || host=="") return cb(err = new Error('No MQTT host defined'));
    if(port===undefined || port=="") return cb(err = new Error('No MQTT port defined'));
    // A client that is reconnecting by itself is left alone.
    if(mqtt_client!==undefined && mqtt_client.reconnecting===true) return cb(null,true);
    if(mqtt_client===undefined || mqtt_client.connected!==true) {
        if(startingMQTT===false) {
            startingMQTT = true;
            startMQTT(host,port,user,pass).then(result => {
                startingMQTT = false
                config.mqtt.host = host;
                config.mqtt.port = port;
                config.mqtt.enable = true;
                updateSensors(config);
                cb(null,true);
            }).catch((error => {
                startingMQTT = false
                console.log(error)
                if(mqtt_client!==undefined) {
                    mqtt_client.end(true);
                    mqtt_client = undefined;
                }
                console.log('Terminated MQTT session');
                return cb(null,false)
            }));
        } else {
            return cb(null,true)
        }
    } else {
        return cb(null,true)
    }
}
const publishMQTT = (topic,message,retain=false) => {
    if(mqtt_client!==undefined) {
        if(mqtt_client.connected===true && mqtt_client.disconnecting!==true) {
            mqtt_client.publish(topic, String(message),{retain:retain});
        }
    }
}
const publishMQTTpromise = (topic,message,retain=false) => {
    return new Promise((resolve,reject) => {
        if(mqtt_client!==undefined && mqtt_client.connected===true && mqtt_client.disconnecting!==true) {
            mqtt_client.publish(topic, String(message),{retain:retain},(err) => {
                if(err) return reject(err);
                resolve(true);
            });
        } else {
            reject(false);
        }
    });
}
const redOn = (enable=true) => {
    core.send({type:"red",data:enable});
}
const updateSensors = (config) => {
    if(config.home===undefined) {
        config.home = {};
        updateConfig(config);
    }
	if(config.home.inside_sensors===undefined) {
        config.home.inside_sensors = [];
        updateConfig(config);
    }
	
    for (const arr of config.home.inside_sensors) {
        if(arr.source=="mqtt") {
            let found = false;
            for (i = 0; i < mqtt_subcribers.length; i = i + 1) {
                if(mqtt_subcribers[i]===arr.register) found = true;
            }
            if(found===false) {
                mqtt_subcribers.push(arr.register);
            }
        }
    }
    if(mqtt_client!==undefined && mqtt_client.connected===true) {
        for (const arr of mqtt_subcribers) {
            mqtt_client.subscribe(arr);
            nibeEmit.emit('updateSensor',true);
        }
    }
}
const addSensor = (data) => {
    updateConfig(data);
    updateSensors(data);
}
const removeSensor = (data) => {
    if(config.home.inside_sensors!==undefined) {
        let i = config.home.inside_sensors.findIndex(i => i.register == data.register);
        if(i!==-1) {
            config.home.inside_sensors.splice(i,1);
            i = mqtt_subcribers.findIndex(i => i == data);
            mqtt_subcribers.splice(i,1);
            let mqttRemove = data.register.replace(/\//g,"_");
            delete mqttData[mqttRemove];
            updateConfig(config);
            mqtt_client.unsubscribe(data.register);
            nibeEmit.emit('updateSensor',true);
        }
    }
}
const getMQTTData = (data) => {
    const promise = new Promise((resolve,reject) => {
        if(data!==undefined) data = data.replace(/\//g,"_");
    if(mqttData[data]!==undefined) {
        resolve(mqttData[data]);
    } else {
        reject({})
    }
    });
    return promise;
}
const writeLog = (data,plugin,level) => {
    let from = "System";
    if(plugin=="fan") from = "Automatiskt luftflöde";
    if(plugin=="hw") from = "Varmvattenreglering";
    if(plugin=="weather") from = "Prognosreglering";
    if(plugin=="diagnostic") from = "Diagnostik";
    if(level=="info" || level=="error") {
        nibeEmit.emit('fault',{from:from,message:data});
    }
    if(config.log[plugin]!==undefined) {
        log(config.log.enable,data,config.log[plugin],from);
    }
    
    return;
}
const setDocker = (cmd) => {
    docker = cmd;
}
const updateID = (model,firmware) => {
    // The ping to Anerdins cloud is opt-in (config.system.telemetry = true).
    if(config.system===undefined || config.system.telemetry!==true) return;
    if(os['wlan0']!==undefined) {
        sendID('wlan0',model,firmware)
    } else if(os['eth0']!==undefined) {
        sendID('eth0',model,firmware)
    }
}
function sendID(dev,model,firmware) {
    
    let mac = os[dev][0].mac.substr(os[dev][0].mac.length - 8)
    let hash = crypto.createHash('md5').update(mac).digest("hex")
    let shortHash = hash.substr(hash.length - 10)
    if(config.system!==undefined && (config.system.id===undefined || config.system.id===0)) {
        config.system.id = shortHash;
        updateConfig(config);
    }
    let version;
    if(config.update!==undefined) version = config.update.version;
    const postData = JSON.stringify({
        id:shortHash,model:model,fw:firmware,version:version
    });
    logx(`Posting following information to Anerdins Cloud: ${postData}, `,'debug',"Cloud");
    const options = {
        hostname: 'nibepi.anerdins.se',
        port: 18081,
        path: '/',
        method: 'POST',
        headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
        }
    };
    try {
        const req = http.request(options, (res) => {
        // Write data to request body
        res.on('data', (d) => {
            process.stdout.write(d+"\n")
        
  	})

});
req.on('socket', function(socket) {
    socket.setTimeout(5000, function () {   // set short timeout so discovery fails fast
        //console.log('Timeout connecting to ' + options.hostname);
        req.abort();    // kill socket
    });
    socket.on('error', function (err) { // this catches ECONNREFUSED events
        //console.log('Connection refused connecting to ' + options.hostname);
        req.abort();    // kill socket
    });
}); // handle connection events and errors
req.on("error", (err) => {
    //console.log(err);
})

	req.write(postData);
        req.end();
       }
       catch (e) {
        console.log('Error in presentation')
       }
}
module.exports = {
    reqData:reqData,
    setData:setData,
    addRegister:addRegister,
    removeRegister:removeRegister,
    initiateCore:initiateCore,
    stopCore:stopCore,
    resetCore:resetCore,
    data:nibeEmit,
    getConfig:getConfig,
    setConfig:updateConfig,
    getRegister:getRegister,
    handleMQTT:handleMQTT,
    redOn:redOn,
    addSensor: addSensor,
    removeSensor: removeSensor,
    getMQTTData:getMQTTData,
    log:writeLog,
    saveGraph:saveGraph,
    requireGraph:requireGraph,
    setDocker:setDocker,
    refreshConfig:refreshConfig
}
